using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Configuration;
using Jiass.Agent.Services;

namespace Jiass.Agent.Emulators.Optimization;

public sealed class OptimizationProfileService(ISystemInfoProvider systemInfo)
{
    public IReadOnlyList<OptimizationProfileSpecDto> GetAdaptedProfiles()
    {
        var sys = systemInfo.GetSystemInfo();
        var hostRam = sys.TotalRamMb > 0 ? sys.TotalRamMb : 8192;
        var hostCores = Math.Max(1, sys.LogicalProcessorCount);
        var maxCores = Math.Clamp(hostCores, 1, 8);
        var safeRamCap = ConfigurationAdapterShared.ComputeSafeRamCeiling(hostRam);

        // Adapt RAM targets conservatively so we never over-commit host memory.
        var lowRam = Math.Clamp(2048, 1024, safeRamCap);
        var balancedRam = Math.Clamp(hostRam >= 16_000 ? 4096 : 3072, 1024, safeRamCap);
        var perfRam = Math.Clamp(hostRam >= 16_000 ? 6144 : hostRam >= 12_000 ? 4096 : 3072, 1024, safeRamCap);

        var lowCores = Math.Clamp(2, 1, maxCores);
        var balancedCores = Math.Clamp(4, 1, maxCores);
        var perfCores = Math.Clamp(Math.Min(6, hostCores), 1, maxCores);

        return
        [
            new OptimizationProfileSpecDto(
                Id: "performance",
                Name: "Performance Mode",
                Tier: "performance",
                Tagline: "Higher FPS ceiling & responsive renderer",
                Description:
                "Allocates higher verified CPU cores and RAM within safe host bounds, enables High FPS (120 FPS), disables VSync, and uses Software/Hardware ASTC cleanly without unverified tweaks.",
                RecommendedFor: ["Single-instance gaming", "16+ GB RAM hosts", "High refresh monitors"],
                Notes: "Actual FPS depends on host hardware and game title; restart emulator after applying.",
                RestartRequired: true,
                AdaptedToHostRamMb: hostRam,
                AdaptedToHostCores: hostCores,
                TargetSettings: new OptimizationTargetSettingsDto(
                    CpuCores: perfCores,
                    RamMb: perfRam,
                    FpsTarget: 120,
                    ResolutionWidth: 1600,
                    ResolutionHeight: 900,
                    Dpi: 240,
                    GraphicsRenderer: "OpenGL",
                    VsyncEnabled: false,
                    AstcTextureMode: "Software")),

            new OptimizationProfileSpecDto(
                Id: "balanced",
                Name: "Balanced Mode",
                Tier: "balanced",
                Tagline: "Steady 60 FPS with moderate host footprint",
                Description:
                "Balances emulator smoothness with background Windows stability using moderate CPU/RAM limits, 1600x900 display resolution, and a locked 60 FPS ceiling.",
                RecommendedFor: ["Daily gameplay + browser multitasking", "8–16 GB RAM hosts"],
                Notes: "Safe everyday default for both BlueStacks 5 and MSI App Player 5.",
                RestartRequired: true,
                AdaptedToHostRamMb: hostRam,
                AdaptedToHostCores: hostCores,
                TargetSettings: new OptimizationTargetSettingsDto(
                    CpuCores: balancedCores,
                    RamMb: balancedRam,
                    FpsTarget: 60,
                    ResolutionWidth: 1600,
                    ResolutionHeight: 900,
                    Dpi: 240,
                    GraphicsRenderer: "OpenGL",
                    VsyncEnabled: false,
                    AstcTextureMode: "Software")),

            new OptimizationProfileSpecDto(
                Id: "low_resource",
                Name: "Low Resource Mode",
                Tier: "low_resource",
                Tagline: "Minimal RAM, CPU & lower display load",
                Description:
                "Reduces CPU cores, RAM allocation, and display framebuffer resolution (1280x720) to ease memory and CPU pressure on constrained laptops or multi-instance setups.",
                RecommendedFor: ["Laptops on battery", "Multi-instance farming", "8 GB or tighter hosts"],
                Notes: "Reduces memory pressure significantly compared to 1080p/120 FPS configs.",
                RestartRequired: true,
                AdaptedToHostRamMb: hostRam,
                AdaptedToHostCores: hostCores,
                TargetSettings: new OptimizationTargetSettingsDto(
                    CpuCores: lowCores,
                    RamMb: lowRam,
                    FpsTarget: 60,
                    ResolutionWidth: 1280,
                    ResolutionHeight: 720,
                    Dpi: 240,
                    GraphicsRenderer: "OpenGL",
                    VsyncEnabled: true,
                    AstcTextureMode: "Disabled")),

            new OptimizationProfileSpecDto(
                Id: "custom",
                Name: "Custom Mode",
                Tier: "custom",
                Tagline: "Manual capability-bounded tuning",
                Description:
                "Apply your exact verified CPU, RAM, FPS, resolution, DPI, renderer, and VSync choices within safe schema bounds.",
                RecommendedFor: ["Power users", "Per-title display preferences"],
                Notes: "All custom fields remain validated against adapter schema limits.",
                RestartRequired: true,
                AdaptedToHostRamMb: hostRam,
                AdaptedToHostCores: hostCores,
                TargetSettings: new OptimizationTargetSettingsDto())
        ];
    }

    public OptimizationProfileSpecDto? FindProfile(string profileId) =>
        GetAdaptedProfiles().FirstOrDefault(p =>
            string.Equals(p.Id, profileId?.Trim(), StringComparison.OrdinalIgnoreCase));
}
