using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Win32;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class EmulatorManagementAndApiTests
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private const string BsDir = @"D:\Emulators\BlueStacks_nxt";
    private const string BsExe = @"D:\Emulators\BlueStacks_nxt\HD-Player.exe";

    [Fact]
    public async Task HttpEndpoints_ReturnDetectedEmulators_ValidateIds_AndBlockMutatingRoutesByDefault()
    {
        var (registry, fs, meta, inspector, _) = CreateSampleEnvironment(runningPid: 5511);

        await using var factory = new TestAgentFactoryWithMocks(registry, fs, meta, inspector, authorizer: null);
        using var client = factory.CreateClient();

        // 1. Catalog endpoint
        var listResp = await client.GetAsync("/api/agent/emulators");
        Assert.Equal(HttpStatusCode.OK, listResp.StatusCode);
        var listEnvelope = await listResp.Content.ReadFromJsonAsync<ApiEnvelope<EmulatorCatalogDto>>(JsonOptions);
        var emulator = Assert.Single(listEnvelope!.Data!.Emulators);

        // 2. Detail endpoint
        var detailResp = await client.GetAsync($"/api/agent/emulators/{emulator.EmulatorId}");
        Assert.Equal(HttpStatusCode.OK, detailResp.StatusCode);

        // 3. Processes endpoint
        var procResp = await client.GetAsync($"/api/agent/emulators/{emulator.EmulatorId}/processes");
        Assert.Equal(HttpStatusCode.OK, procResp.StatusCode);
        var procEnvelope = await procResp.Content.ReadFromJsonAsync<ApiEnvelope<IReadOnlyList<EmulatorProcessDto>>>(JsonOptions);
        Assert.Equal(5511, Assert.Single(procEnvelope!.Data!).ProcessId);

        // 4. Refresh endpoint
        var refreshResp = await client.PostAsync("/api/agent/emulators/refresh", null);
        Assert.Equal(HttpStatusCode.OK, refreshResp.StatusCode);

        // 5. Invalid emulator ID rejected cleanly with 400
        var invalidIdResp = await client.GetAsync("/api/agent/emulators/bad$id!");
        Assert.Equal(HttpStatusCode.BadRequest, invalidIdResp.StatusCode);

        // 6. Unknown emulator ID returns 404 EMU_NOT_FOUND
        var missingResp = await client.GetAsync("/api/agent/emulators/bluestacks-00000000");
        Assert.Equal(HttpStatusCode.NotFound, missingResp.StatusCode);

        // 7. Process-changing HTTP endpoints require authenticated Host session (401 when unauthenticated)!
        foreach (var op in new[] { "start", "shutdown", "restart" })
        {
            var blocked = await client.PostAsync($"/api/agent/emulators/{emulator.EmulatorId}/{op}", null);
            Assert.Equal(HttpStatusCode.Unauthorized, blocked.StatusCode);
            var blockedEnv = await blocked.Content.ReadFromJsonAsync<ApiEnvelope<EmulatorProcessOperationResultDto>>(JsonOptions);
            Assert.NotNull(blockedEnv);
            Assert.False(blockedEnv.Ok);
            Assert.Equal(ApiErrorCodes.AuthUnauthorized, blockedEnv.Error?.Code);
        }
    }

    [Fact]
    public async Task AuthorizedProcessManager_ValidatesShutdownAndRestartGracefully()
    {
        var (registry, fs, meta, inspector, controller) = CreateSampleEnvironment(runningPid: 7788);
        var manager = CreateManager(registry, fs, meta, inspector, controller);

        // Discover valid ID
        var emulators = await GetCatalogIds(registry, fs, meta, inspector);
        var bsId = Assert.Single(emulators);

        // 1. Authorized graceful shutdown succeeds without force-killing
        var shutdownOk = await manager.ShutdownAsync(bsId, CancellationToken.None);
        Assert.Equal(StatusCodes.Status200OK, shutdownOk.HttpStatusCode);
        Assert.True(shutdownOk.Result.Executed);
        Assert.Contains(7788, controller.GracefulShutdownRequests);

        // 2. If graceful shutdown fails, restart ABORTS cleanly and does NOT launch new instance!
        controller.NextShutdownExitsCleanly = false;
        var failedRestart = await manager.RestartAsync(bsId, CancellationToken.None);
        Assert.Equal(StatusCodes.Status422UnprocessableEntity, failedRestart.HttpStatusCode);
        Assert.Equal(ApiErrorCodes.EmuOperationFailed, failedRestart.ErrorCode);
        Assert.Empty(controller.StartedCommands);

        // 3. When graceful shutdown succeeds, restart shuts down cleanly then launches validated exe!
        controller.NextShutdownExitsCleanly = true;
        var okRestart = await manager.RestartAsync(bsId, CancellationToken.None);
        Assert.Equal(StatusCodes.Status200OK, okRestart.HttpStatusCode);
        Assert.True(okRestart.Result.Executed);
        Assert.Single(controller.StartedCommands);
        Assert.Equal(BsExe, controller.StartedCommands[0].ExecutablePath);
    }

    [Fact]
    public async Task AuthorizedProcessManager_RejectsUnsupportedVersionsAndMissingTargets()
    {
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();
        var inspector = new FakeProcessInspector();
        var controller = new FakeProcessController();

        var oldDir = @"D:\Legacy\BlueStacks";
        var oldExe = Path.Combine(oldDir, "HD-Player.exe");
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks",
            new Dictionary<string, string?> { ["InstallDir"] = oldDir, ["Version"] = "3.1.0.0" });
        fs.AddFile(oldExe);
        meta.SetMetadata(oldExe, new ExecutableMetadataResult(true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "3.1.0.0", "3.1.0.0", "BlueStack Systems", true));

        var manager = CreateManager(registry, fs, meta, inspector, controller);
        var legacyId = Assert.Single(await GetCatalogIds(registry, fs, meta, inspector));

        var blockedLegacy = await manager.StartAsync(legacyId, CancellationToken.None);
        Assert.Equal(StatusCodes.Status501NotImplemented, blockedLegacy.HttpStatusCode);
        Assert.Equal(ApiErrorCodes.EmuUnsupportedOperation, blockedLegacy.ErrorCode);
        Assert.Empty(controller.StartedCommands);

        var invalidIdOutcome = await manager.StartAsync("../cmd.exe", CancellationToken.None);
        Assert.Equal(StatusCodes.Status400BadRequest, invalidIdOutcome.HttpStatusCode);
        Assert.Equal(ApiErrorCodes.ValidationError, invalidIdOutcome.ErrorCode);
    }

    [Fact]
    public async Task ProcessManager_InWindowsSession0_SupportsInteractiveLaunchShutdownAndRestart()
    {
        var (registry, fs, meta, inspector, controller) = CreateSampleEnvironment(runningPid: 8899);
        var opts = Options.Create(new AgentOptions
        {
            Emulators = new AgentEmulatorDetectionOptions { EnableAuthenticatedProcessControl = true }
        });
        var sessionZeroRuntime = new AgentRuntimeState(isWindowsServiceOverride: true, sessionIdOverride: 0);
        var engine = new EmulatorDetectionEngine(
            [
                new BlueStacksDetectionAdapter(registry, fs, meta),
                new MsiAppPlayerDetectionAdapter(registry, fs, meta)
            ],
            inspector,
            fs,
            sessionZeroRuntime,
            opts,
            NullLogger<EmulatorDetectionEngine>.Instance);
        using var cache = new EmulatorDetectionCacheService(engine, opts, NullLogger<EmulatorDetectionCacheService>.Instance);
        var manager = new EmulatorProcessManager(
            cache,
            fs,
            meta,
            controller,
            sessionZeroRuntime,
            opts,
            NullLogger<EmulatorProcessManager>.Instance);

        var catalog = await cache.GetCatalogAsync(CancellationToken.None);
        var bs = Assert.Single(catalog.Emulators);

        Assert.True(bs.Capabilities.SupportsStart);
        Assert.Null(bs.Capabilities.StartBlockedReason);

        var startBlocked = await manager.StartAsync(bs.EmulatorId, CancellationToken.None);
        Assert.Equal(StatusCodes.Status409Conflict, startBlocked.HttpStatusCode);
        Assert.Equal("already_running", startBlocked.Result.Outcome);
        Assert.Empty(controller.StartedCommands);

        var restarted = await manager.RestartAsync(bs.EmulatorId, CancellationToken.None);
        Assert.Equal(StatusCodes.Status200OK, restarted.HttpStatusCode);
        Assert.Equal("restarted", restarted.Result.Outcome);
        Assert.Single(controller.GracefulShutdownRequests);
        Assert.Single(controller.StartedCommands);
    }

    [Fact]
    public async Task HttpEndpoints_WithExplicitTestAuthorizer_VerifyAuthorizedRestartFlow()
    {
        var (registry, fs, meta, inspector, controller) = CreateSampleEnvironment(runningPid: 6600);
        await using var factory = new TestAgentFactoryWithMocks(
            registry,
            fs,
            meta,
            inspector,
            new AllowingTestAuthorizer(),
            controller);

        using var client = factory.CreateClient();
        var listEnv = await client.GetFromJsonAsync<ApiEnvelope<EmulatorCatalogDto>>("/api/agent/emulators", JsonOptions);
        var bsId = Assert.Single(listEnv!.Data!.Emulators).EmulatorId;

        var restartResp = await client.PostAsJsonAsync(
            $"/api/agent/emulators/{bsId}/restart",
            new ProcessConfirmRequestDto(Confirmed: true));
        Assert.Equal(HttpStatusCode.OK, restartResp.StatusCode);
        var opEnv = await restartResp.Content.ReadFromJsonAsync<ApiEnvelope<EmulatorProcessOperationResultDto>>(JsonOptions);
        Assert.True(opEnv!.Ok);
        Assert.Equal("restarted", opEnv.Data!.Outcome);
        Assert.Contains(6600, controller.GracefulShutdownRequests);
        Assert.Single(controller.StartedCommands);
    }

    private static (
        FakeRegistryReader Registry,
        FakeFileSystemReader Fs,
        FakeExecutableMetadataReader Meta,
        FakeProcessInspector Inspector,
        FakeProcessController Controller) CreateSampleEnvironment(int runningPid)
    {
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();
        var inspector = new FakeProcessInspector();
        var controller = new FakeProcessController();

        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
            new Dictionary<string, string?> { ["InstallDir"] = BsDir, ["Version"] = "5.21.1.0" });
        fs.AddFile(BsExe);
        meta.SetMetadata(BsExe, new ExecutableMetadataResult(
            true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "5.21.1.0", "5.21.1.0", "Now.gg, INC", true));

        inspector.Processes.Add(new ObservedProcessRecord(
            runningPid, "HD-Player", BsExe, DateTimeOffset.UtcNow.AddMinutes(-3), 1, true, true, false));

        return (registry, fs, meta, inspector, controller);
    }

    private static EmulatorProcessManager CreateManager(
        IRegistryReader registry,
        IFileSystemReader fs,
        IExecutableMetadataReader meta,
        IProcessInspector inspector,
        IProcessController controller)
    {
        var opts = Options.Create(new AgentOptions());
        var runtime = new AgentRuntimeState();
        var engine = new EmulatorDetectionEngine(
            [
                new BlueStacksDetectionAdapter(registry, fs, meta),
                new MsiAppPlayerDetectionAdapter(registry, fs, meta)
            ],
            inspector,
            fs,
            runtime,
            opts,
            NullLogger<EmulatorDetectionEngine>.Instance);
        var cache = new EmulatorDetectionCacheService(engine, opts, NullLogger<EmulatorDetectionCacheService>.Instance);

        return new EmulatorProcessManager(
            cache,
            fs,
            meta,
            controller,
            runtime,
            opts,
            NullLogger<EmulatorProcessManager>.Instance);
    }

    private static async Task<IReadOnlyList<string>> GetCatalogIds(
        IRegistryReader registry,
        IFileSystemReader fs,
        IExecutableMetadataReader meta,
        IProcessInspector inspector)
    {
        var opts = Options.Create(new AgentOptions());
        var engine = new EmulatorDetectionEngine(
            [
                new BlueStacksDetectionAdapter(registry, fs, meta),
                new MsiAppPlayerDetectionAdapter(registry, fs, meta)
            ],
            inspector,
            fs,
            new AgentRuntimeState(),
            opts,
            NullLogger<EmulatorDetectionEngine>.Instance);
        using var cache = new EmulatorDetectionCacheService(engine, opts, NullLogger<EmulatorDetectionCacheService>.Instance);
        var catalog = await cache.GetCatalogAsync(CancellationToken.None);
        return catalog.Emulators.Select(e => e.EmulatorId).ToArray();
    }

    private sealed class AllowingTestAuthorizer : ILocalRequestAuthorizer
    {
        public ProcessAuthorizationResult AuthorizeProcessOperation(
            HttpContext httpContext,
            string emulatorId,
            string operation) =>
            new(true, StatusCodes.Status200OK, string.Empty, "Authorized in test harness.");
    }

    private sealed class TestAgentFactoryWithMocks(
        IRegistryReader registry,
        IFileSystemReader fs,
        IExecutableMetadataReader meta,
        IProcessInspector inspector,
        ILocalRequestAuthorizer? authorizer,
        IProcessController? controller = null)
        : WebApplicationFactory<Program>, IDisposable
    {
        private readonly string _tempDir =
            Path.Combine(Path.GetTempPath(), "jiass-emu-api-test-" + Guid.NewGuid().ToString("N"));

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureAppConfiguration((_, cfg) =>
            {
                cfg.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Agent:DataDirectory"] = _tempDir,
                    ["Agent:Security:AllowPortlessLocalhostInTests"] = "true",
                    ["Agent:Emulators:EnableAuthenticatedProcessControl"] = authorizer is null ? "false" : "true"
                });
            });

            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IRegistryReader>();
                services.RemoveAll<IFileSystemReader>();
                services.RemoveAll<IExecutableMetadataReader>();
                services.RemoveAll<IProcessInspector>();
                services.RemoveAll<IProcessController>();

                services.AddSingleton(registry);
                services.AddSingleton(fs);
                services.AddSingleton(meta);
                services.AddSingleton(inspector);
                services.AddSingleton<IProcessController>(controller ?? new FakeProcessController());

                if (authorizer is not null)
                {
                    services.RemoveAll<ILocalRequestAuthorizer>();
                    services.AddSingleton(authorizer);
                }
            });
        }

        public new void Dispose()
        {
            base.Dispose();
            if (Directory.Exists(_tempDir))
            {
                try { Directory.Delete(_tempDir, recursive: true); } catch (IOException) { }
            }
        }
    }
}
