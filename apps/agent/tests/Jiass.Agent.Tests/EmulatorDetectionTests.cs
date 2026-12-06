using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Services;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Win32;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class EmulatorDetectionTests
{
    private static readonly string BsDir = @"D:\Emulators\BlueStacks_nxt";
    private static readonly string BsExe = @"D:\Emulators\BlueStacks_nxt\HD-Player.exe";
    private static readonly string MsiDir = @"D:\Emulators\BlueStacks_msi5";
    private static readonly string MsiExe = @"D:\Emulators\BlueStacks_msi5\HD-Player.exe";

    [Fact]
    public void AdaptersAndEngine_DisambiguateBlueStacksAndMsiAppPlayer_EvenWithSharedHdPlayerName()
    {
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();
        var inspector = new FakeProcessInspector();

        // Register BlueStacks 5
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
            new Dictionary<string, string?> { ["InstallDir"] = BsDir, ["Version"] = "5.21.100.1001" });
        registry.AddSubKeyNames(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", ["BlueStacks_nxt", "BlueStacks_msi5"]);
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\BlueStacks_nxt",
            new Dictionary<string, string?>
            {
                ["DisplayName"] = "BlueStacks",
                ["DisplayVersion"] = "5.21.100.1001",
                ["Publisher"] = "now.gg, Inc.",
                ["InstallLocation"] = BsDir
            });
        fs.AddFile(BsExe);
        meta.SetMetadata(BsExe, new ExecutableMetadataResult(
            true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "5.21.100.1001", "5.21.100.1001", "Now.gg, INC", true));

        // Register MSI App Player (matching real OEM metadata where ProductName=BlueStacks and FileDescription=MSI App Player)
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_msi5",
            new Dictionary<string, string?> { ["InstallDir"] = MsiDir, ["Version"] = "5.12.120.6303" });
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\BlueStacks_msi5",
            new Dictionary<string, string?>
            {
                ["DisplayName"] = "MSI App Player Engine",
                ["DisplayVersion"] = "5.12.120.6303",
                ["Publisher"] = "now.gg, Inc.",
                ["InstallLocation"] = MsiDir
            });
        fs.AddFile(MsiExe);
        meta.SetMetadata(MsiExe, new ExecutableMetadataResult(
            true, false, "BlueStacks", "BlueStack Systems", "MSI App Player", "5.12.120.6303", "5.12.120.6303", "Now.gg, INC", true));

        // Both running HD-Player.exe simultaneously + an unknown HD-Player.exe process!
        inspector.Processes.Add(new ObservedProcessRecord(1010, "HD-Player", BsExe, DateTimeOffset.UtcNow.AddMinutes(-5), 1, true, true, false));
        inspector.Processes.Add(new ObservedProcessRecord(2020, "HD-Player", MsiExe, DateTimeOffset.UtcNow.AddMinutes(-2), 1, true, true, false));
        inspector.Processes.Add(new ObservedProcessRecord(2021, "HD-Player", MsiExe, DateTimeOffset.UtcNow.AddMinutes(-1), 1, true, true, false));
        inspector.Processes.Add(new ObservedProcessRecord(3030, "HD-Player", @"D:\RandomTools\HD-Player.exe", DateTimeOffset.UtcNow, 1, false, true, false));

        var engine = CreateEngine(registry, fs, meta, inspector);
        var (installs, warnings, _) = engine.ScanInstallations();
        var catalog = engine.AttachLiveProcesses(installs, warnings, DateTimeOffset.UtcNow, false, false);

        Assert.Equal(2, catalog.Emulators.Count);

        var bs = Assert.Single(catalog.Emulators, e => e.ProductType == EmulatorProductTypes.BlueStacks);
        Assert.Equal(EmulatorDetectionStatuses.Running, bs.DetectionStatus);
        Assert.Equal("high", bs.Confidence);
        Assert.Equal(1010, bs.ProcessId);
        Assert.Single(bs.Processes);

        var msi = Assert.Single(catalog.Emulators, e => e.ProductType == EmulatorProductTypes.MsiAppPlayer);
        Assert.Equal("MSI App Player", msi.DisplayName);
        Assert.Equal(EmulatorDetectionStatuses.Running, msi.DetectionStatus);
        Assert.Equal("high", msi.Confidence);
        Assert.Equal(2, msi.Processes.Count);
        Assert.Contains(msi.Processes, p => p.ProcessId == 2020);
        Assert.Contains(msi.Processes, p => p.ProcessId == 2021);

        var unknown = Assert.Single(catalog.UnmatchedProcesses);
        Assert.Equal(3030, unknown.ProcessId);
        Assert.Equal(EmulatorProductTypes.Unknown, unknown.ProductType);
        Assert.Null(unknown.EmulatorId);
    }

    [Fact]
    public void MultipleBlueStacksInstallations_HaveDistinctDeterministicIds()
    {
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();

        var dir1 = @"D:\Apps\BlueStacks_One";
        var dir2 = @"E:\Games\BlueStacks_Two";
        registry.AddSubKeyNames(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", ["BlueStacks_1", "BlueStacks_2"]);
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\BlueStacks_1",
            new Dictionary<string, string?> { ["DisplayName"] = "BlueStacks 5", ["DisplayVersion"] = "5.20.0.1", ["InstallLocation"] = dir1 });
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\BlueStacks_2",
            new Dictionary<string, string?> { ["DisplayName"] = "BlueStacks 5 Secondary", ["DisplayVersion"] = "5.21.0.2", ["InstallLocation"] = dir2 });

        foreach (var d in new[] { dir1, dir2 })
        {
            var exe = Path.Combine(d, "HD-Player.exe");
            fs.AddFile(exe);
            meta.SetMetadata(exe, new ExecutableMetadataResult(true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "5.20.0.1", "5.20.0.1", "Now.gg, INC", true));
        }

        var engine = CreateEngine(registry, fs, meta, new FakeProcessInspector());
        var (installs, _, _) = engine.ScanInstallations();

        Assert.Equal(2, installs.Count);
        Assert.NotEqual(installs[0].EmulatorId, installs[1].EmulatorId);
        Assert.All(installs, i => Assert.Equal(EmulatorDetectionStatuses.Detected, i.DetectionStatus));
    }

    [Fact]
    public void LegacyVersionAndMissingExe_ClassifyAsUnsupportedOrUnknown()
    {
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();

        var legacyDir = @"D:\Old\BlueStacks";
        var brokenDir = @"D:\Broken\BlueStacks";
        registry.AddSubKeyNames(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", ["BlueStacks_Old", "BlueStacks_Broken"]);
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\BlueStacks_Old",
            new Dictionary<string, string?> { ["DisplayName"] = "BlueStacks 3", ["DisplayVersion"] = "3.7.44.1", ["InstallLocation"] = legacyDir });
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\BlueStacks_Broken",
            new Dictionary<string, string?> { ["DisplayName"] = "BlueStacks Broken", ["DisplayVersion"] = "5.0.0.1", ["InstallLocation"] = brokenDir });

        var legacyExe = Path.Combine(legacyDir, "HD-Player.exe");
        fs.AddFile(legacyExe);
        meta.SetMetadata(legacyExe, new ExecutableMetadataResult(true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "3.7.44.1", "3.7.44.1", "BlueStack Systems", true));
        fs.AddDirectory(brokenDir);

        var engine = CreateEngine(registry, fs, meta, new FakeProcessInspector());
        var (installs, _, _) = engine.ScanInstallations();

        Assert.Contains(installs, i => i.InstallPath == legacyDir && i.DetectionStatus == EmulatorDetectionStatuses.UnsupportedVersion);
        Assert.Contains(installs, i => i.InstallPath == brokenDir && i.DetectionStatus == EmulatorDetectionStatuses.Unknown);
    }

    [Fact]
    public void AccessDeniedAndInvalidPaths_AreHandledSafelyWithoutMisclassification()
    {
        var fs = new WindowsFileSystemReader();
        Assert.Null(fs.TryNormalizeFullPath(@"\\attacker-server\share\HD-Player.exe"));
        Assert.Null(fs.TryNormalizeFullPath(@"relative\HD-Player.exe"));

        var registry = new FakeRegistryReader();
        var fakeFs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();
        var inspector = new FakeProcessInspector();

        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
            new Dictionary<string, string?>(), accessDenied: true);
        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_bgp64",
            new Dictionary<string, string?> { ["InstallDir"] = BsDir });
        fakeFs.AddFile(BsExe);
        meta.SetMetadata(BsExe, new ExecutableMetadataResult(true, AccessDenied: true, null, null, null, null, null, null, false, "UnauthorizedAccessException"));

        // Running HD-Player.exe whose path could not be read due to AccessDenied must go to unmatchedProcesses!
        inspector.Processes.Add(new ObservedProcessRecord(4444, "HD-Player", null, null, 1, false, true, true, "AccessDenied"));

        var engine = CreateEngine(registry, fakeFs, meta, inspector);
        var (installs, warnings, _) = engine.ScanInstallations();
        var catalog = engine.AttachLiveProcesses(installs, warnings, DateTimeOffset.UtcNow, false, false);

        Assert.Contains(installs, i => i.DetectionStatus == EmulatorDetectionStatuses.AccessDenied);
        Assert.Contains(warnings, w => w.Contains("access denied", StringComparison.OrdinalIgnoreCase));
        var deniedProc = Assert.Single(catalog.UnmatchedProcesses);
        Assert.Equal(4444, deniedProc.ProcessId);
        Assert.Equal(EmulatorProductTypes.Unknown, deniedProc.ProductType);
    }

    [Fact]
    public async Task CacheService_UsesTtlEnforcesCooldownAndPreservesValidResultsOnFailure()
    {
        var clock = new MutableTimeProvider(DateTimeOffset.Parse("2026-12-03T10:00:00Z"));
        var registry = new FakeRegistryReader();
        var fs = new FakeFileSystemReader();
        var meta = new FakeExecutableMetadataReader();
        var inspector = new FakeProcessInspector();

        registry.AddValues(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\BlueStacks_nxt",
            new Dictionary<string, string?> { ["InstallDir"] = BsDir, ["Version"] = "5.21.0.1" });
        fs.AddFile(BsExe);
        meta.SetMetadata(BsExe, new ExecutableMetadataResult(true, false, "BlueStacks", "BlueStack Systems", "BlueStacks", "5.21.0.1", "5.21.0.1", "Now.gg, INC", true));

        var opts = Options.Create(new AgentOptions
        {
            Emulators = new AgentEmulatorDetectionOptions
            {
                CacheRefreshIntervalSeconds = 30,
                ManualRefreshCooldownSeconds = 5
            }
        });

        var throwingAdapter = new ConditionalFailingAdapter(new BlueStacksDetectionAdapter(registry, fs, meta));
        var runtime = new AgentRuntimeState();
        var engine = new EmulatorDetectionEngine([throwingAdapter], inspector, fs, runtime, opts, NullLogger<EmulatorDetectionEngine>.Instance, clock);
        using var cache = new EmulatorDetectionCacheService(engine, opts, NullLogger<EmulatorDetectionCacheService>.Instance, clock);

        var first = await cache.GetCatalogAsync(CancellationToken.None);
        Assert.False(first.CacheHit);
        var validInstall = Assert.Single(first.Emulators);
        var callsAfterFirst = registry.ScanCallCount;

        // Within 30s TTL -> CacheHit = true and NO additional registry calls!
        clock.Advance(TimeSpan.FromSeconds(5));
        var second = await cache.GetCatalogAsync(CancellationToken.None);
        Assert.True(second.CacheHit);
        Assert.Equal(callsAfterFirst, registry.ScanCallCount);

        // First explicit manual refresh runs fresh scan; immediate repeat hits cooldown!
        var (manualFirst, firstCooldownActive) = await cache.RefreshManualAsync(CancellationToken.None);
        Assert.False(firstCooldownActive);
        Assert.False(manualFirst.CacheHit);

        var (cooldownResp, cooldownActive) = await cache.RefreshManualAsync(CancellationToken.None);
        Assert.True(cooldownActive);
        Assert.True(cooldownResp.CacheHit);

        // Advance past cooldown and simulate partial scan exception -> previous valid detection MUST be preserved!
        clock.Advance(TimeSpan.FromSeconds(10));
        throwingAdapter.ShouldThrow = true;
        var (preserved, activeAfter) = await cache.RefreshManualAsync(CancellationToken.None);
        Assert.False(activeAfter);
        Assert.Single(preserved.Emulators);
        Assert.Equal(validInstall.EmulatorId, preserved.Emulators[0].EmulatorId);
        Assert.NotEmpty(preserved.PartialFailures);
    }

    private static EmulatorDetectionEngine CreateEngine(
        IRegistryReader registry,
        IFileSystemReader fs,
        IExecutableMetadataReader meta,
        IProcessInspector inspector)
    {
        var opts = Options.Create(new AgentOptions());
        return new EmulatorDetectionEngine(
            [
                new BlueStacksDetectionAdapter(registry, fs, meta),
                new MsiAppPlayerDetectionAdapter(registry, fs, meta)
            ],
            inspector,
            fs,
            new AgentRuntimeState(),
            opts,
            NullLogger<EmulatorDetectionEngine>.Instance);
    }

    private sealed class ConditionalFailingAdapter(IEmulatorDetectionAdapter inner) : IEmulatorDetectionAdapter
    {
        public bool ShouldThrow { get; set; }
        public string ProductType => inner.ProductType;
        public AdapterDetectionResult DetectInstallations(DateTimeOffset detectedAtUtc)
        {
            if (ShouldThrow)
            {
                throw new IOException("Simulated transient registry/FS error.");
            }
            return inner.DetectInstallations(detectedAtUtc);
        }
    }
}
