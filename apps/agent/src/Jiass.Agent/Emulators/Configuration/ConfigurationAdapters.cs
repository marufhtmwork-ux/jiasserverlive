using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Detection;
using Microsoft.Win32;

namespace Jiass.Agent.Emulators.Configuration;

public interface IEmulatorConfigurationAdapter
{
    string ProductType { get; }
    Task<EmulatorConfigurationDocumentDto> ReadConfigurationAsync(
        DetectedEmulatorDto emulator,
        long hostTotalRamMb,
        int hostLogicalCores,
        CancellationToken cancellationToken);
}

internal static class ConfigurationAdapterShared
{
    public static readonly (int Width, int Height)[] AllowedResolutions =
    [
        (1280, 720),
        (1600, 900),
        (1920, 1080),
        (2560, 1440)
    ];

    public static readonly int[] AllowedDpis = [160, 240, 320];

    public static bool TryResolveConfigFilePath(
        DetectedEmulatorDto emulator,
        string[] registrySubKeys,
        string[] programDataFolderNames,
        IRegistryReader registry,
        IFileSystemReader fileSystem,
        IFileContentStore fileStore,
        out string configPath)
    {
        var candidates = new List<(string ConfigPath, string AllowedRoot)>();

        foreach (var subKey in registrySubKeys)
        {
            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            {
                var res = registry.ReadValues(RegistryHive.LocalMachine, view, subKey);
                if (!res.Exists || res.AccessDenied)
                {
                    continue;
                }

                if (res.Values.TryGetValue("DataDir", out var dataDirRaw) && !string.IsNullOrWhiteSpace(dataDirRaw))
                {
                    var normalizedDataDir = fileSystem.TryNormalizeFullPath(dataDirRaw);
                    if (normalizedDataDir is not null)
                    {
                        var parent = Path.GetFileName(normalizedDataDir).Equals("Engine", StringComparison.OrdinalIgnoreCase)
                            ? Path.GetDirectoryName(normalizedDataDir) ?? normalizedDataDir
                            : normalizedDataDir;

                        var normParent = fileSystem.TryNormalizeFullPath(parent);
                        if (normParent is not null)
                        {
                            candidates.Add((Path.Combine(normParent, "bluestacks.conf"), normParent));
                        }
                    }
                }
            }
        }

        var commonAppData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
        if (!string.IsNullOrWhiteSpace(commonAppData))
        {
            foreach (var folder in programDataFolderNames)
            {
                var root = fileSystem.TryNormalizeFullPath(Path.Combine(commonAppData, folder));
                if (root is not null)
                {
                    candidates.Add((Path.Combine(root, "bluestacks.conf"), root));
                }
            }
        }

        foreach (var (candidateFile, allowedRoot) in candidates.DistinctBy(c => c.ConfigPath, StringComparer.OrdinalIgnoreCase))
        {
            var normalizedFile = fileSystem.TryNormalizeFullPath(candidateFile);
            if (normalizedFile is null ||
                !fileSystem.IsPathUnderRoot(normalizedFile, allowedRoot) ||
                !string.Equals(Path.GetFileName(normalizedFile), "bluestacks.conf", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (fileStore.FileExists(normalizedFile))
            {
                configPath = normalizedFile;
                return true;
            }
        }

        configPath = candidates.FirstOrDefault().ConfigPath ?? string.Empty;
        return false;
    }

    public static async Task<EmulatorConfigurationDocumentDto> ReadFromVerifiedConfAsync(
        DetectedEmulatorDto emulator,
        string[] registrySubKeys,
        string[] programDataFolders,
        IRegistryReader registry,
        IFileSystemReader fileSystem,
        IFileContentStore fileStore,
        long hostTotalRamMb,
        int hostLogicalCores,
        CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow.ToString("O");
        var isMajorFiveOrNewer = EmulatorDetectionHelpers.TryParseMajorVersion(emulator.Version, out var major) && major >= 5;

        if (!isMajorFiveOrNewer ||
            emulator.DetectionStatus is EmulatorDetectionStatuses.UnsupportedVersion or EmulatorDetectionStatuses.Unknown or EmulatorDetectionStatuses.AccessDenied)
        {
            return new EmulatorConfigurationDocumentDto(
                EmulatorId: emulator.EmulatorId,
                ProductType: emulator.ProductType,
                DisplayName: emulator.DisplayName,
                Version: emulator.Version,
                IsSupportedVersion: false,
                UnsupportedReason:
                $"Version '{emulator.Version ?? "unknown"}' is not verified for Phase 6 bluestacks.conf optimization (requires confirmed v5.x installation).",
                ConfigFilePath: string.Empty,
                ConfigFileExists: false,
                RequiresStopBeforeWrite: true,
                IsCurrentlyRunning: emulator.RunningStatus == "running",
                Instances: [],
                SettingsSchema: BuildSchema(supportedVersion: false, anyVulkanSupported: false, hostTotalRamMb, hostLogicalCores),
                ReadAt: now);
        }

        var found = TryResolveConfigFilePath(
            emulator,
            registrySubKeys,
            programDataFolders,
            registry,
            fileSystem,
            fileStore,
            out var configPath);

        if (!found || string.IsNullOrWhiteSpace(configPath))
        {
            return new EmulatorConfigurationDocumentDto(
                EmulatorId: emulator.EmulatorId,
                ProductType: emulator.ProductType,
                DisplayName: emulator.DisplayName,
                Version: emulator.Version,
                IsSupportedVersion: true,
                UnsupportedReason: "Verified bluestacks.conf file was not found inside the expected data directory.",
                ConfigFilePath: configPath,
                ConfigFileExists: false,
                RequiresStopBeforeWrite: true,
                IsCurrentlyRunning: emulator.RunningStatus == "running",
                Instances: [],
                SettingsSchema: BuildSchema(supportedVersion: false, anyVulkanSupported: false, hostTotalRamMb, hostLogicalCores),
                ReadAt: now);
        }

        var raw = await fileStore.ReadAllTextAsync(configPath, cancellationToken);
        var doc = BluestacksConfDocument.Parse(raw);
        var instances = doc.ReadInstances();
        var anyVulkan = instances.Any(i => i.VulkanSupported);

        return new EmulatorConfigurationDocumentDto(
            EmulatorId: emulator.EmulatorId,
            ProductType: emulator.ProductType,
            DisplayName: emulator.DisplayName,
            Version: emulator.Version,
            IsSupportedVersion: true,
            UnsupportedReason: null,
            ConfigFilePath: configPath,
            ConfigFileExists: true,
            RequiresStopBeforeWrite: true,
            IsCurrentlyRunning: emulator.RunningStatus == "running",
            Instances: instances,
            SettingsSchema: BuildSchema(supportedVersion: true, anyVulkanSupported: anyVulkan, hostTotalRamMb, hostLogicalCores),
            ReadAt: now);
    }

    public static IReadOnlyList<EmulatorSettingDescriptorDto> BuildSchema(
        bool supportedVersion,
        bool anyVulkanSupported,
        long hostTotalRamMb,
        int hostLogicalCores)
    {
        var maxCores = Math.Clamp(hostLogicalCores > 0 ? hostLogicalCores : Environment.ProcessorCount, 1, 8);
        var maxSafeRam = ComputeSafeRamCeiling(hostTotalRamMb);
        var products = new[] { EmulatorProductTypes.BlueStacks, EmulatorProductTypes.MsiAppPlayer };
        var rendererValues = anyVulkanSupported ? new[] { "DirectX", "OpenGL", "Vulkan" } : new[] { "DirectX", "OpenGL" };

        return
        [
            new("cpuCores", "CPU Allocation (Cores)", "performance", "integer", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", 1, maxCores, Math.Min(4, maxCores).ToString(),
                [], true, true, products, "5.x"),
            new("ramMb", "Memory Allocation (RAM MB)", "performance", "integer", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", 1024, maxSafeRam, Math.Min(4096, maxSafeRam).ToString(),
                [], true, true, products, "5.x"),
            new("fpsTarget", "Frame Rate Limit (FPS)", "performance", "integer", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", 30, 240, "60",
                [], true, true, products, "5.x"),
            new("resolutionWidth", "Display Width", "display", "enum", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", 1280, 2560, "1600",
                ["1280", "1600", "1920", "2560"], true, true, products, "5.x"),
            new("resolutionHeight", "Display Height", "display", "enum", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", 720, 1440, "900",
                ["720", "900", "1080", "1440"], true, true, products, "5.x"),
            new("dpi", "Display Pixel Density (DPI)", "display", "enum", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", 160, 320, "240",
                ["160", "240", "320"], true, true, products, "5.x"),
            new("graphicsRenderer", "Graphics Renderer", "graphics", "enum", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", null, null, "OpenGL",
                rendererValues, true, true, products, "5.x"),
            new("vsyncEnabled", "Vertical Sync (VSync)", "graphics", "boolean", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", 0, 1, "false",
                ["false", "true"], true, true, products, "5.x"),
            new("astcTextureMode", "ASTC Texture Decoding", "graphics", "enum", supportedVersion,
                supportedVersion ? null : "Requires verified v5.x installation.", null, null, "Software",
                ["Disabled", "Software", "Hardware"], true, true, products, "5.x")
        ];
    }

    public static int ComputeSafeRamCeiling(long hostTotalRamMb)
    {
        if (hostTotalRamMb <= 0)
        {
            return 8192;
        }

        // Never allocate more than 75% of physical host RAM or 12288 MB ceiling in bluestacks.conf
        var seventyFivePct = (int)(hostTotalRamMb * 0.75);
        return Math.Clamp(seventyFivePct, 2048, 12288);
    }
}

public sealed class BlueStacksConfigurationAdapter(
    IRegistryReader registry,
    IFileSystemReader fileSystem,
    IFileContentStore fileStore) : IEmulatorConfigurationAdapter
{
    private static readonly string[] RegistryKeys =
    [
        @"SOFTWARE\BlueStacks_nxt",
        @"SOFTWARE\BlueStacks_bgp64"
    ];

    private static readonly string[] DataFolders =
    [
        "BlueStacks_nxt",
        "BlueStacks_bgp64"
    ];

    public string ProductType => EmulatorProductTypes.BlueStacks;

    public Task<EmulatorConfigurationDocumentDto> ReadConfigurationAsync(
        DetectedEmulatorDto emulator,
        long hostTotalRamMb,
        int hostLogicalCores,
        CancellationToken cancellationToken) =>
        ConfigurationAdapterShared.ReadFromVerifiedConfAsync(
            emulator,
            RegistryKeys,
            DataFolders,
            registry,
            fileSystem,
            fileStore,
            hostTotalRamMb,
            hostLogicalCores,
            cancellationToken);
}

public sealed class MsiAppPlayerConfigurationAdapter(
    IRegistryReader registry,
    IFileSystemReader fileSystem,
    IFileContentStore fileStore) : IEmulatorConfigurationAdapter
{
    private static readonly string[] RegistryKeys =
    [
        @"SOFTWARE\BlueStacks_msi5",
        @"SOFTWARE\BlueStacks_msi2"
    ];

    private static readonly string[] DataFolders =
    [
        "BlueStacks_msi5",
        "BlueStacks_msi2"
    ];

    public string ProductType => EmulatorProductTypes.MsiAppPlayer;

    public Task<EmulatorConfigurationDocumentDto> ReadConfigurationAsync(
        DetectedEmulatorDto emulator,
        long hostTotalRamMb,
        int hostLogicalCores,
        CancellationToken cancellationToken) =>
        ConfigurationAdapterShared.ReadFromVerifiedConfAsync(
            emulator,
            RegistryKeys,
            DataFolders,
            registry,
            fileSystem,
            fileStore,
            hostTotalRamMb,
            hostLogicalCores,
            cancellationToken);
}
