using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json;
using Jiass.Agent.Api;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Configuration;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Emulators.Optimization;
using Jiass.Agent.Networking;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Win32;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class OptimizationAndBackupTests
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private const string SampleConf = """
        # Top comment must stay preserved
        bst.guid="keep-this-guid-intact"
        bst.bluestacks_account_id="acct-123"
        bst.installed_images="Pie64,Nougat32"
        bst.instance.Pie64.display_name="BlueStacks Pie64"
        bst.instance.Pie64.cpus="2"
        bst.instance.Pie64.ram="2048"
        bst.instance.Pie64.max_fps="60"
        bst.instance.Pie64.enable_high_fps="0"
        bst.instance.Pie64.enable_vsync="1"
        bst.instance.Pie64.fb_width="1280"
        bst.instance.Pie64.fb_height="720"
        bst.instance.Pie64.dpi="240"
        bst.instance.Pie64.graphics_renderer="gl"
        bst.instance.Pie64.astc_decoding_mode="software"
        bst.instance.Pie64.vulkan_supported="0"
        bst.instance.Pie64.device_custom_model="ROG Phone"
        bst.instance.Nougat32.display_name="Nougat Secondary"
        bst.instance.Nougat32.cpus="2"
        bst.instance.Nougat32.ram="2048"
        """;

    [Fact]
    public async Task ConfigAdapters_ReadBlueStacksAndMsiConfs_RejectLegacyVersions()
    {
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var fileStore = new FakeFileContentStore();

        const string bsConf = @"D:\Data\BlueStacks_nxt\bluestacks.conf";
        const string msiConf = @"D:\Data\BlueStacks_msi5\bluestacks.conf";

        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
            new Dictionary<string, string?> { ["DataDir"] = @"D:\Data\BlueStacks_nxt\Engine" });
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_msi5",
            new Dictionary<string, string?> { ["DataDir"] = @"D:\Data\BlueStacks_msi5\Engine" });

        fileStore.SetFile(bsConf, SampleConf);
        fileStore.SetFile(msiConf, SampleConf.Replace("BlueStacks Pie64", "MSI App Player"));

        var bsAdapter = new BlueStacksConfigurationAdapter(registry, fs, fileStore);
        var msiAdapter = new MsiAppPlayerConfigurationAdapter(registry, fs, fileStore);

        var bsEmu = CreateDetected("bluestacks-1111aaaa", EmulatorProductTypes.BlueStacks, "BlueStacks 5", @"D:\Emulators\BlueStacks_nxt", "5.21.0.1");
        var msiEmu = CreateDetected("msi-2222bbbb", EmulatorProductTypes.MsiAppPlayer, "MSI App Player", @"D:\Emulators\BlueStacks_msi5", "5.12.120.6303");
        var legacyEmu = CreateDetected("bluestacks-3333cccc", EmulatorProductTypes.BlueStacks, "BlueStacks 4", @"D:\Old\BlueStacks", "4.280.0.1022");

        var bsDoc = await bsAdapter.ReadConfigurationAsync(bsEmu, 32_768, 8, CancellationToken.None);
        Assert.True(bsDoc.IsSupportedVersion);
        Assert.True(bsDoc.ConfigFileExists);
        Assert.Equal(2, bsDoc.Instances.Count);
        Assert.Equal(2, bsDoc.Instances[1].CpuCores); // Pie64 comes after Nougat32 alphabetically
        Assert.False(bsDoc.Instances[1].VulkanSupported);

        var msiDoc = await msiAdapter.ReadConfigurationAsync(msiEmu, 32_768, 8, CancellationToken.None);
        Assert.True(msiDoc.IsSupportedVersion);
        Assert.Contains(msiDoc.Instances, i => i.DisplayName == "MSI App Player");

        var legacyDoc = await bsAdapter.ReadConfigurationAsync(legacyEmu, 32_768, 8, CancellationToken.None);
        Assert.False(legacyDoc.IsSupportedVersion);
        Assert.All(legacyDoc.SettingsSchema, s => Assert.False(s.Supported));
    }

    [Fact]
    public async Task OptimizationEngine_PreservesUnrelatedKeys_RejectsInvalidAndRunning_AndRollsBackOnVerificationFailure()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-opt-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);
        try
        {
            const string bsConf = @"D:\Data\BlueStacks_nxt\bluestacks.conf";
            var registry = new FakeRegistryReader();
            var fs = new FakeFileSystemReader();
            var meta = new FakeExecutableMetadataReader();
            var inspector = new FakeProcessInspector();
            var fileStore = new FakeFileContentStore();

            registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
                new Dictionary<string, string?>
                {
                    ["InstallDir"] = @"D:\Emulators\BlueStacks_nxt",
                    ["DataDir"] = @"D:\Data\BlueStacks_nxt\Engine",
                    ["Version"] = "5.21.0.1"
                });
            fs.AddFile(@"D:\Emulators\BlueStacks_nxt\HD-Player.exe");
            meta.SetMetadata(@"D:\Emulators\BlueStacks_nxt\HD-Player.exe",
                new ExecutableMetadataResult(true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "5.21.0.1", "5.21.0.1", "Now.gg, INC", true));
            fileStore.SetFile(bsConf, SampleConf);

            var (engine, backupSvc, _, opts) = CreateEngineStack(tempDir, registry, fs, meta, inspector, fileStore, hostRamMb: 32_768, hostCores: 8);
            var bsId = EmulatorDetectionHelpers.ComputeEmulatorId(EmulatorProductTypes.BlueStacks, @"D:\Emulators\BlueStacks_nxt");

            // 1. Out-of-range & unsupported Vulkan rejected cleanly
            var badRange = await engine.ApplyAsync(
                new OptimizationApplyRequestDto(bsId, "Pie64", "custom",
                    new OptimizationTargetSettingsDto(CpuCores: 64, GraphicsRenderer: "Vulkan"), true),
                CancellationToken.None);
            Assert.Equal(400, badRange.StatusCode);
            Assert.Equal(OptimizationErrorCodes.OptOutOfRange, badRange.Result.ErrorCode);

            var badVulkan = await engine.ApplyAsync(
                new OptimizationApplyRequestDto(bsId, "Pie64", "custom",
                    new OptimizationTargetSettingsDto(GraphicsRenderer: "Vulkan"), true),
                CancellationToken.None);
            Assert.Equal(400, badVulkan.StatusCode);
            Assert.Equal(OptimizationErrorCodes.OptUnsupportedSetting, badVulkan.Result.ErrorCode);

            // 2. Running emulator blocks write with 409 EMU_STOP_REQUIRED
            inspector.Processes.Add(new ObservedProcessRecord(1234, "HD-Player", @"D:\Emulators\BlueStacks_nxt\HD-Player.exe", DateTimeOffset.UtcNow, 1, true, true, false));
            var runningBlocked = await engine.ApplyAsync(
                new OptimizationApplyRequestDto(bsId, "Pie64", "balanced", null, true),
                CancellationToken.None);
            Assert.Equal(409, runningBlocked.StatusCode);
            Assert.Equal(OptimizationErrorCodes.EmuStopRequired, runningBlocked.Result.ErrorCode);

            // Stop emulator for subsequent write tests
            inspector.Processes.Clear();

            // 3. Simulated post-write verification failure triggers automatic rollback!
            fileStore.CorruptOnVerifyAfterWrite = true;
            var rolledBack = await engine.ApplyAsync(
                new OptimizationApplyRequestDto(bsId, "Pie64", "performance", null, true),
                CancellationToken.None);
            Assert.Equal(422, rolledBack.StatusCode);
            Assert.False(rolledBack.Result.Success);
            Assert.False(rolledBack.Result.Verified);
            Assert.True(rolledBack.Result.RolledBack);
            Assert.Equal(OptimizationErrorCodes.OptRollbackTriggered, rolledBack.Result.ErrorCode);
            Assert.Contains("bst.instance.Pie64.cpus=\"2\"", fileStore.GetFile(bsConf), StringComparison.Ordinal);

            // 4. Clean Apply succeeds, creates verified backup, and preserves comments + unrelated entries!
            fileStore.CorruptOnVerifyAfterWrite = false;
            var ok = await engine.ApplyAsync(
                new OptimizationApplyRequestDto(bsId, "Pie64", "performance", null, true),
                CancellationToken.None);
            Assert.Equal(200, ok.StatusCode);
            Assert.True(ok.Result.Success);
            Assert.True(ok.Result.Verified);
            Assert.NotNull(ok.Result.BackupId);

            var updatedText = fileStore.GetFile(bsConf);
            Assert.Contains("# Top comment must stay preserved", updatedText, StringComparison.Ordinal);
            Assert.Contains("bst.guid=\"keep-this-guid-intact\"", updatedText, StringComparison.Ordinal);
            Assert.Contains("bst.bluestacks_account_id=\"acct-123\"", updatedText, StringComparison.Ordinal);
            Assert.Contains("bst.instance.Pie64.device_custom_model=\"ROG Phone\"", updatedText, StringComparison.Ordinal);
            Assert.Contains("bst.instance.Nougat32.ram=\"2048\"", updatedText, StringComparison.Ordinal);
            Assert.Contains("bst.instance.Pie64.max_fps=\"120\"", updatedText, StringComparison.Ordinal);
            Assert.Contains("bst.instance.Pie64.enable_high_fps=\"1\"", updatedText, StringComparison.Ordinal);

            // 5. Corrupting a backup fails SHA-256 integrity and refuses restore!
            var backupPath = Path.Combine(tempDir, "backups", $"{ok.Result.BackupId}.conf");
            await File.WriteAllTextAsync(backupPath, "tampered-corrupt-content");
            var (corruptStatus, errCode, _, _) = await engine.RestoreSpecificBackupAsync(ok.Result.BackupId!, CancellationToken.None);
            Assert.Equal(422, corruptStatus);
            Assert.Equal(OptimizationErrorCodes.OptBackupCorrupt, errCode);

            // 6. Concurrent modifications serialize cleanly via SemaphoreSlim without corruption
            fileStore.WriteDelayMs = 20;
            var t1 = engine.ApplyAsync(new OptimizationApplyRequestDto(bsId, "Pie64", "balanced", null, true), CancellationToken.None);
            var t2 = engine.ApplyAsync(new OptimizationApplyRequestDto(bsId, "Pie64", "low_resource", null, true), CancellationToken.None);
            var concurrent = await Task.WhenAll(t1, t2);
            Assert.All(concurrent, r => Assert.Equal(200, r.StatusCode));
            Assert.True(backupSvc.ListBackups(bsId).Count >= 3);
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
            }
        }
    }

    [Fact]
    public async Task BackupService_RejectsIncompatibleProductOrVersionBackups()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-bkp-compat-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);
        try
        {
            var opts = Options.Create(new AgentOptions { DataDirectory = tempDir });
            var paths = AgentStoragePaths.Resolve(opts.Value);
            var fileStore = new FakeFileContentStore();
            const string bsConf = @"D:\Data\BlueStacks_nxt\bluestacks.conf";
            fileStore.SetFile(bsConf, SampleConf);

            var backups = new ConfigurationBackupService(paths, fileStore, opts, NullLogger<ConfigurationBackupService>.Instance);
            var bsEmu = CreateDetected("bluestacks-aaaabbbb", EmulatorProductTypes.BlueStacks, "BlueStacks 5", @"D:\Emulators\BlueStacks_nxt", "5.21.0.1");
            var created = await backups.CreateBackupAsync(bsEmu, "Pie64", bsConf, "manual", "Test", CancellationToken.None);

            // Different product type -> rejected
            var msiEmu = CreateDetected("msi-ccccdddd", EmulatorProductTypes.MsiAppPlayer, "MSI App Player", @"D:\Emulators\BlueStacks_msi5", "5.12.0.1");
            var wrongProduct = await backups.RestoreBackupAsync(created.BackupId, msiEmu, bsConf, CancellationToken.None);
            Assert.False(wrongProduct.Success);
            Assert.Equal(OptimizationErrorCodes.OptUnsupportedSetting, wrongProduct.ErrorCode);

            // Incompatible major version -> rejected
            var oldBs = CreateDetected("bluestacks-old", EmulatorProductTypes.BlueStacks, "BlueStacks 4", @"D:\Old\BS4", "4.280.0.1");
            var wrongVer = await backups.RestoreBackupAsync(created.BackupId, oldBs, bsConf, CancellationToken.None);
            Assert.False(wrongVer.Success);
            Assert.Equal(OptimizationErrorCodes.OptUnsupportedSetting, wrongVer.ErrorCode);
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
            }
        }
    }

    [Fact]
    public void AdaptiveProfilesAndSystemRecommendations_ReflectHostHardwareWithoutMutatingOs()
    {
        var lowSpecInfo = new FakeSystemInfoProvider(8192, 1024, 88, 2);
        var lowProfiles = new OptimizationProfileService(lowSpecInfo).GetAdaptedProfiles();
        var lowPerf = Assert.Single(lowProfiles, p => p.Id == "performance");
        Assert.Equal(2, lowPerf.TargetSettings.CpuCores);
        Assert.True(lowPerf.TargetSettings.RamMb <= 3072);

        var sampler = new FakeTelemetrySampler(new LiveSystemTelemetryDto(82.0, 7168, 8192, 1024, 88, false, null, null, null, DateTimeOffset.UtcNow.ToString("O")));
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-sysopt-" + Guid.NewGuid().ToString("N"));
        try
        {
            var history = new OptimizationHistoryService(AgentStoragePaths.Resolve(new AgentOptions { DataDirectory = tempDir }), Options.Create(new AgentOptions()));
            var sysOpt = new SystemOptimizationService(sampler, lowSpecInfo, history);
            var status = sysOpt.GetSystemReadinessStatus();

            Assert.Equal("caution", status.ReadinessStatus);
            Assert.Contains(status.Recommendations, r => r.Id == "rec_high_memory");
            Assert.Contains(status.Recommendations, r => r.Id == "rec_cpu_pressure");
            Assert.All(status.Recommendations, r => Assert.False(r.AutomaticActionTaken));
        }
        finally
        {
            if (Directory.Exists(tempDir)) try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task HttpPhase6Endpoints_EnforceAuthCsrfHostOnlyAndConfirmation()
    {
        var port = GetFreeLoopbackPort();
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-p6-http-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);

        const string bsConf = @"D:\Data\BlueStacks_nxt\bluestacks.conf";
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();
        var inspector = new FakeProcessInspector();
        var fileStore = new FakeFileContentStore();

        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
            new Dictionary<string, string?>
            {
                ["InstallDir"] = @"D:\Emulators\BlueStacks_nxt",
                ["DataDir"] = @"D:\Data\BlueStacks_nxt\Engine",
                ["Version"] = "5.21.0.1"
            });
        fs.AddFile(@"D:\Emulators\BlueStacks_nxt\HD-Player.exe");
        meta.SetMetadata(@"D:\Emulators\BlueStacks_nxt\HD-Player.exe",
            new ExecutableMetadataResult(true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "5.21.0.1", "5.21.0.1", "Now.gg, INC", true));
        fileStore.SetFile(bsConf, SampleConf);

        var bsId = EmulatorDetectionHelpers.ComputeEmulatorId(EmulatorProductTypes.BlueStacks, @"D:\Emulators\BlueStacks_nxt");

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = Environments.Production });
        builder.Services.Configure<AgentOptions>(o =>
        {
            o.Port = port;
            o.DataDirectory = tempDir;
            o.Network.LanEnabled = true;
        });

        var resolvedOpts = new AgentOptions { Port = port, DataDirectory = tempDir, Network = new AgentNetworkOptions { LanEnabled = true } };
        var paths = AgentStoragePaths.Resolve(resolvedOpts);
        paths.TryEnsureDirectories(out _);

        var dynamicKestrel = new DynamicKestrelConfigProvider();
        dynamicKestrel.UpdateBoundUrls(["127.0.0.1"], port);
        var kestrelRoot = new ConfigurationBuilder().Add(dynamicKestrel).Build();
        builder.WebHost.ConfigureKestrel(server => server.Configure(kestrelRoot, reloadOnChange: true));

        builder.Services.AddSingleton(paths);
        builder.Services.AddSingleton(dynamicKestrel);
        builder.Services.AddSingleton<ISecretProtector>(_ => new DpapiSecretProtector(DataProtectionScope.CurrentUser));
        builder.Services.AddSingleton<DpapiSecretStore>();
        builder.Services.AddSingleton<LocalRateLimiter>();
        builder.Services.AddSingleton<AgentRuntimeState>();
        builder.Services.AddSingleton<ISystemInfoProvider>(new FakeSystemInfoProvider(32_768, 24_000, 25, 8));
        builder.Services.AddSingleton<ISystemTelemetrySampler>(new FakeTelemetrySampler(new LiveSystemTelemetryDto(20, 8192, 32_768, 24_576, 25, false, null, null, null, DateTimeOffset.UtcNow.ToString("O"))));
        builder.Services.AddSingleton<INetworkInterfaceProvider>(new DummyNicProvider());
        builder.Services.AddSingleton<LanNetworkService>();
        builder.Services.AddSingleton<AgentSessionStore>();
        builder.Services.AddSingleton<PairingManager>();
        builder.Services.AddSingleton<TelemetryWebSocketManager>();
        builder.Services.AddSingleton<IRegistryReader>(registry);
        builder.Services.AddSingleton<IFileSystemReader>(fs);
        builder.Services.AddSingleton<IExecutableMetadataReader>(meta);
        builder.Services.AddSingleton<IProcessInspector>(inspector);
        builder.Services.AddSingleton<IProcessController, FakeProcessController>();
        builder.Services.AddSingleton<IBoosterProcessTuner, FakeBoosterProcessTuner>();
        builder.Services.AddSingleton<IFileContentStore>(fileStore);
        builder.Services.AddSingleton<IEmulatorDetectionAdapter, BlueStacksDetectionAdapter>();
        builder.Services.AddSingleton<EmulatorDetectionEngine>();
        builder.Services.AddSingleton<EmulatorDetectionCacheService>();
        builder.Services.AddSingleton<EmulatorBoosterService>();
        builder.Services.AddSingleton<ILocalRequestAuthorizer, Phase5SessionProcessAuthorizer>();
        builder.Services.AddSingleton<EmulatorProcessManager>();
        builder.Services.AddSingleton<IEmulatorConfigurationAdapter, BlueStacksConfigurationAdapter>();
        builder.Services.AddSingleton<OptimizationProfileService>();
        builder.Services.AddSingleton<OptimizationValidationService>();
        builder.Services.AddSingleton<ConfigurationBackupService>();
        builder.Services.AddSingleton<OptimizationHistoryService>();
        builder.Services.AddSingleton<SystemOptimizationService>();
        builder.Services.AddSingleton<OptimizationEngine>();
        builder.Services.AddSingleton<IOptimizationEngine>(sp => sp.GetRequiredService<OptimizationEngine>());

        await using var app = builder.Build();
        _ = app.Services.GetRequiredService<LanNetworkService>();
        app.UseMiddleware<ApiExceptionHandlingMiddleware>();
        app.UseMiddleware<LocalSecurityMiddleware>();
        app.MapAgentEndpoints();
        app.MapEmulatorEndpoints();
        app.MapPhase5Endpoints();
        app.MapPhase6Endpoints();

        try
        {
            await app.StartAsync();

            var hostCookies = new CookieContainer();
            using var hostHandler = new HttpClientHandler { CookieContainer = hostCookies };
            using var hostHttp = new HttpClient(hostHandler) { BaseAddress = new Uri($"http://127.0.0.1:{port}") };

            // 1. Unauthenticated access rejected with 401
            var unauthResp = await hostHttp.GetAsync($"/api/agent/emulators/{bsId}/configuration");
            Assert.Equal(HttpStatusCode.Unauthorized, unauthResp.StatusCode);

            // 2. Host bootstrap session succeeds
            var hostSessResp = await hostHttp.PostAsync("/api/agent/auth/host-session", null);
            var hostSess = await hostSessResp.Content.ReadFromJsonAsync<ApiEnvelope<AgentSessionDto>>(JsonOptions);
            var hostCsrf = hostSess!.Data!.CsrfToken!;

            // 3. Remote paired LAN user CAN apply optimization (full Read+Write parity across all paired devices)!
            var sessions = app.Services.GetRequiredService<AgentSessionStore>();
            var (lanSess, lanToken) = sessions.CreateSession("mobile", "Phone", "Chrome", "192.168.1.40", true, true);
            using var lanHandler = new HttpClientHandler { UseCookies = false };
            using var lanHttp = new HttpClient(lanHandler) { BaseAddress = new Uri($"http://127.0.0.1:{port}") };

            using var lanApply = new HttpRequestMessage(HttpMethod.Post, "/api/agent/optimization/apply");
            lanApply.Headers.Add("Cookie", $"{AgentSessionStore.SessionCookieName}={lanToken}");
            lanApply.Headers.Add("X-CSRF-Token", lanSess.CsrfToken);
            lanApply.Content = JsonContent.Create(new OptimizationApplyRequestDto(bsId, "Pie64", "balanced", null, true));
            var lanAllowed = await lanHttp.SendAsync(lanApply);
            Assert.Equal(HttpStatusCode.OK, lanAllowed.StatusCode);

            // 4. Host missing confirmation -> 400 VALIDATION_ERROR
            using var noConfirm = new HttpRequestMessage(HttpMethod.Post, "/api/agent/optimization/apply");
            noConfirm.Headers.Add("X-CSRF-Token", hostCsrf);
            noConfirm.Content = JsonContent.Create(new OptimizationApplyRequestDto(bsId, "Pie64", "balanced", null, false));
            Assert.Equal(HttpStatusCode.BadRequest, (await hostHttp.SendAsync(noConfirm)).StatusCode);

            // 5. Host confirmed apply -> 200 OK with backup + verified, followed by explicit rollback -> 200 OK
            using var hostApply = new HttpRequestMessage(HttpMethod.Post, "/api/agent/optimization/apply");
            hostApply.Headers.Add("X-CSRF-Token", hostCsrf);
            hostApply.Content = JsonContent.Create(new OptimizationApplyRequestDto(bsId, "Pie64", "performance", null, true));
            var applyResp = await hostHttp.SendAsync(hostApply);
            Assert.Equal(HttpStatusCode.OK, applyResp.StatusCode);
            var applyEnv = await applyResp.Content.ReadFromJsonAsync<ApiEnvelope<OptimizationApplyResultDto>>(JsonOptions);
            Assert.True(applyEnv!.Data!.Success);
            Assert.True(applyEnv.Data.Verified);

            using var hostRollback = new HttpRequestMessage(HttpMethod.Post, "/api/agent/optimization/rollback");
            hostRollback.Headers.Add("X-CSRF-Token", hostCsrf);
            hostRollback.Content = JsonContent.Create(new OptimizationRollbackRequestDto(bsId, true));
            var rollbackResp = await hostHttp.SendAsync(hostRollback);
            Assert.Equal(HttpStatusCode.OK, rollbackResp.StatusCode);

            // Invalid backupId format rejected cleanly
            using var badDel = new HttpRequestMessage(HttpMethod.Delete, "/api/agent/backups/invalid$id");
            badDel.Headers.Add("X-CSRF-Token", hostCsrf);
            Assert.Equal(HttpStatusCode.BadRequest, (await hostHttp.SendAsync(badDel)).StatusCode);

            // 6. Booster On/Off endpoints work from both Host & paired Mobile with persistence + CSRF check
            var boosterInit = await hostHttp.GetFromJsonAsync<ApiEnvelope<BoosterStatusDto>>("/api/agent/optimization/booster", JsonOptions);
            Assert.False(boosterInit!.Data!.Enabled);
            Assert.Equal("Normal", boosterInit.Data.PriorityMode);

            using var noCsrfBooster = new HttpRequestMessage(HttpMethod.Post, "/api/agent/optimization/booster");
            noCsrfBooster.Content = JsonContent.Create(new BoosterToggleRequestDto(true));
            Assert.Equal(HttpStatusCode.Forbidden, (await hostHttp.SendAsync(noCsrfBooster)).StatusCode);

            using var enableBooster = new HttpRequestMessage(HttpMethod.Post, "/api/agent/optimization/booster");
            enableBooster.Headers.Add("Cookie", $"{AgentSessionStore.SessionCookieName}={lanToken}");
            enableBooster.Headers.Add("X-CSRF-Token", lanSess.CsrfToken);
            enableBooster.Content = JsonContent.Create(new BoosterToggleRequestDto(true));
            var boosterOnResp = await lanHttp.SendAsync(enableBooster);
            Assert.Equal(HttpStatusCode.OK, boosterOnResp.StatusCode);
            var boosterOn = await boosterOnResp.Content.ReadFromJsonAsync<ApiEnvelope<BoosterStatusDto>>(JsonOptions);
            Assert.True(boosterOn!.Data!.Enabled);
            Assert.Equal("AboveNormal", boosterOn.Data.PriorityMode);

            using var disableBooster = new HttpRequestMessage(HttpMethod.Post, "/api/agent/optimization/booster");
            disableBooster.Headers.Add("X-CSRF-Token", hostCsrf);
            disableBooster.Content = JsonContent.Create(new BoosterToggleRequestDto(false));
            var boosterOffResp = await hostHttp.SendAsync(disableBooster);
            Assert.Equal(HttpStatusCode.OK, boosterOffResp.StatusCode);
            var boosterOff = await boosterOffResp.Content.ReadFromJsonAsync<ApiEnvelope<BoosterStatusDto>>(JsonOptions);
            Assert.False(boosterOff!.Data!.Enabled);
            Assert.Equal("Normal", boosterOff.Data.PriorityMode);

            await app.StopAsync();
        }
        finally
        {
            if (Directory.Exists(tempDir)) try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
        }
    }

    private static (OptimizationEngine Engine, ConfigurationBackupService Backups, OptimizationHistoryService History, IOptions<AgentOptions> Opts)
        CreateEngineStack(
            string tempDir,
            FakeRegistryReader registry,
            FakeFileSystemReader fs,
            FakeExecutableMetadataReader meta,
            FakeProcessInspector inspector,
            FakeFileContentStore fileStore,
            long hostRamMb,
            int hostCores)
    {
        var opts = Options.Create(new AgentOptions { DataDirectory = tempDir });
        var paths = AgentStoragePaths.Resolve(opts.Value);
        paths.TryEnsureDirectories(out _);

        var sysInfo = new FakeSystemInfoProvider(hostRamMb, hostRamMb / 2, 50, hostCores);
        var runtime = new AgentRuntimeState();
        var detEngine = new EmulatorDetectionEngine(
            [new BlueStacksDetectionAdapter(registry, fs, meta), new MsiAppPlayerDetectionAdapter(registry, fs, meta)],
            inspector, fs, runtime, opts, NullLogger<EmulatorDetectionEngine>.Instance);
        var cache = new EmulatorDetectionCacheService(detEngine, opts, NullLogger<EmulatorDetectionCacheService>.Instance);

        var profiles = new OptimizationProfileService(sysInfo);
        var validator = new OptimizationValidationService();
        var backups = new ConfigurationBackupService(paths, fileStore, opts, NullLogger<ConfigurationBackupService>.Instance);
        var history = new OptimizationHistoryService(paths, opts);

        var engine = new OptimizationEngine(
            cache,
            [new BlueStacksConfigurationAdapter(registry, fs, fileStore), new MsiAppPlayerConfigurationAdapter(registry, fs, fileStore)],
            profiles,
            validator,
            backups,
            history,
            fileStore,
            sysInfo,
            NullLogger<OptimizationEngine>.Instance);

        return (engine, backups, history, opts);
    }

    private static DetectedEmulatorDto CreateDetected(string id, string product, string display, string installPath, string version) =>
        new(id, product, display, installPath, Path.Combine(installPath, "HD-Player.exe"), version, "Now.gg, INC",
            EmulatorDetectionStatuses.Stopped, "stopped", null, null, "high", 90, [],
            new DetectedEmulatorCapabilitiesDto(true, true, true, null, null, null), [], DateTimeOffset.UtcNow.ToString("O"));

    private static int GetFreeLoopbackPort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private sealed class FakeSystemInfoProvider(long totalRamMb, long availRamMb, int memLoad, int cores) : ISystemInfoProvider
    {
        public AgentSystemInfoResponse GetSystemInfo() =>
            new("Microsoft Windows 11", "10.0.26300", "X64", "X64", "Test CPU", cores, totalRamMb, availRamMb, memLoad);
    }

    private sealed class FakeTelemetrySampler(LiveSystemTelemetryDto sample) : ISystemTelemetrySampler
    {
        public LiveSystemTelemetryDto Sample() => sample;
    }

    private sealed class DummyNicProvider : INetworkInterfaceProvider
    {
        public event EventHandler? NetworkChanged { add { } remove { } }
        public IReadOnlyList<ObservedNetworkInterface> GetInterfaces() => [];
    }

    [Fact]
    public async Task EmulatorBoosterService_AppliesAndRestoresPriorityAndPersistsPreference()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-booster-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);

        try
        {
            var registry = new FakeRegistryReader();
            var fs = new FakeFileSystemReader();
            var meta = new FakeExecutableMetadataReader();
            var inspector = new FakeProcessInspector();
            var tuner = new FakeBoosterProcessTuner();

            registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
                new Dictionary<string, string?>
                {
                    ["InstallDir"] = @"D:\Emulators\BlueStacks_nxt",
                    ["DataDir"] = @"D:\Data\BlueStacks_nxt\Engine",
                    ["Version"] = "5.21.0.1"
                });
            fs.AddFile(@"D:\Emulators\BlueStacks_nxt\HD-Player.exe");
            meta.SetMetadata(@"D:\Emulators\BlueStacks_nxt\HD-Player.exe",
                new ExecutableMetadataResult(true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "5.21.0.1", "5.21.0.1", "Now.gg, INC", true));
            inspector.Processes.Add(new ObservedProcessRecord(9911, "HD-Player", @"D:\Emulators\BlueStacks_nxt\HD-Player.exe", DateTimeOffset.UtcNow, 1, true, true, false));

            var opts = Options.Create(new AgentOptions { DataDirectory = tempDir });
            var paths = AgentStoragePaths.Resolve(opts.Value);
            paths.TryEnsureDirectories(out _);

            var detEngine = new EmulatorDetectionEngine(
                [new BlueStacksDetectionAdapter(registry, fs, meta)],
                inspector, fs, new AgentRuntimeState(), opts, NullLogger<EmulatorDetectionEngine>.Instance);
            using var cache = new EmulatorDetectionCacheService(detEngine, opts, NullLogger<EmulatorDetectionCacheService>.Instance);

            var booster = new EmulatorBoosterService(cache, tuner, paths, NullLogger<EmulatorBoosterService>.Instance);
            Assert.False(booster.IsEnabled);

            var onStatus = await booster.SetEnabledAsync(true, CancellationToken.None);
            Assert.True(onStatus.Enabled);
            Assert.Equal("AboveNormal", onStatus.PriorityMode);
            Assert.Equal([9911], onStatus.BoostedProcessIds);
            Assert.True(tuner.AppliedStates[9911]);

            var reloaded = new EmulatorBoosterService(cache, tuner, paths, NullLogger<EmulatorBoosterService>.Instance);
            Assert.True(reloaded.IsEnabled);

            var offStatus = await reloaded.SetEnabledAsync(false, CancellationToken.None);
            Assert.False(offStatus.Enabled);
            Assert.Equal("Normal", offStatus.PriorityMode);
            Assert.Empty(offStatus.BoostedProcessIds);
            Assert.False(tuner.AppliedStates[9911]);
        }
        finally
        {
            if (Directory.Exists(tempDir)) try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
        }
    }

    private sealed class FakeBoosterProcessTuner : IBoosterProcessTuner
    {
        public Dictionary<int, bool> AppliedStates { get; } = [];
        public bool TrySetProcessPriority(int processId, string expectedExecutablePath, bool highResponsiveness)
        {
            AppliedStates[processId] = highResponsiveness;
            return true;
        }
    }
}
