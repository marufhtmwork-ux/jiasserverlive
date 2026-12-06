using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Configuration;

namespace Jiass.Agent.Emulators.Optimization;

public sealed record OptimizationValidationOutcome(
    bool IsValid,
    string? ErrorCode,
    string? Message,
    EmulatorInstanceConfigurationDto? TargetInstance);

public sealed class OptimizationValidationService
{
    public OptimizationValidationOutcome Validate(
        EmulatorConfigurationDocumentDto configDoc,
        string instanceId,
        OptimizationTargetSettingsDto requested,
        long hostTotalRamMb,
        int hostLogicalCores,
        bool requireStoppedState)
    {
        if (!configDoc.IsSupportedVersion)
        {
            return new OptimizationValidationOutcome(
                false,
                OptimizationErrorCodes.OptUnsupportedSetting,
                configDoc.UnsupportedReason ?? "Emulator version is not supported for configuration optimization.",
                null);
        }

        if (!configDoc.ConfigFileExists || string.IsNullOrWhiteSpace(configDoc.ConfigFilePath))
        {
            return new OptimizationValidationOutcome(
                false,
                ApiErrorCodes.EmuOperationFailed,
                "Verified emulator configuration file does not exist.",
                null);
        }

        if (!BluestacksConfDocument.IsValidInstanceId(instanceId))
        {
            return new OptimizationValidationOutcome(
                false,
                ApiErrorCodes.ValidationError,
                "Invalid emulator instance identifier.",
                null);
        }

        var instance = configDoc.Instances.FirstOrDefault(i =>
            string.Equals(i.InstanceId, instanceId, StringComparison.Ordinal));
        if (instance is null)
        {
            return new OptimizationValidationOutcome(
                false,
                ApiErrorCodes.EmuNotFound,
                $"Instance '{instanceId}' was not found inside configuration.",
                null);
        }

        if (requireStoppedState && configDoc.IsCurrentlyRunning)
        {
            return new OptimizationValidationOutcome(
                false,
                OptimizationErrorCodes.EmuStopRequired,
                $"{configDoc.DisplayName} is currently running (HD-Player.exe active). Stop the emulator before applying configuration changes so it does not overwrite bluestacks.conf on exit.",
                instance);
        }

        var maxCores = Math.Clamp(hostLogicalCores > 0 ? hostLogicalCores : Environment.ProcessorCount, 1, 8);
        var maxRam = ConfigurationAdapterShared.ComputeSafeRamCeiling(hostTotalRamMb);

        if (requested.CpuCores.HasValue && (requested.CpuCores.Value < 1 || requested.CpuCores.Value > maxCores))
        {
            return FailRange($"CPU cores must be between 1 and {maxCores} on this host.", instance);
        }

        if (requested.RamMb.HasValue && (requested.RamMb.Value < 1024 || requested.RamMb.Value > maxRam))
        {
            return FailRange($"RAM allocation must be between 1024 MB and {maxRam} MB on this host.", instance);
        }

        if (requested.FpsTarget.HasValue && (requested.FpsTarget.Value < 30 || requested.FpsTarget.Value > 240))
        {
            return FailRange("FPS limit must be between 30 and 240.", instance);
        }

        if (requested.ResolutionWidth.HasValue != requested.ResolutionHeight.HasValue)
        {
            return new OptimizationValidationOutcome(
                false,
                OptimizationErrorCodes.OptOutOfRange,
                "Both ResolutionWidth and ResolutionHeight must be specified together.",
                instance);
        }

        if (requested.ResolutionWidth.HasValue && requested.ResolutionHeight.HasValue)
        {
            var res = (requested.ResolutionWidth.Value, requested.ResolutionHeight.Value);
            if (!ConfigurationAdapterShared.AllowedResolutions.Contains(res))
            {
                return FailRange($"Resolution {res.Item1}x{res.Item2} is not in the supported preset list.", instance);
            }
        }

        if (requested.Dpi.HasValue && !ConfigurationAdapterShared.AllowedDpis.Contains(requested.Dpi.Value))
        {
            return FailRange("DPI must be one of: 160, 240, or 320.", instance);
        }

        if (!string.IsNullOrWhiteSpace(requested.GraphicsRenderer))
        {
            var r = requested.GraphicsRenderer.Trim();
            if (!r.Equals("DirectX", StringComparison.OrdinalIgnoreCase) &&
                !r.Equals("OpenGL", StringComparison.OrdinalIgnoreCase) &&
                !r.Equals("Vulkan", StringComparison.OrdinalIgnoreCase))
            {
                return new OptimizationValidationOutcome(
                    false,
                    OptimizationErrorCodes.OptUnsupportedSetting,
                    $"Graphics renderer '{r}' is unsupported.",
                    instance);
            }

            if (r.Equals("Vulkan", StringComparison.OrdinalIgnoreCase) && !instance.VulkanSupported)
            {
                return new OptimizationValidationOutcome(
                    false,
                    OptimizationErrorCodes.OptUnsupportedSetting,
                    $"Vulkan renderer is marked unsupported (vulkan_supported=0) on instance '{instanceId}'.",
                    instance);
            }
        }

        if (!string.IsNullOrWhiteSpace(requested.AstcTextureMode))
        {
            var a = requested.AstcTextureMode.Trim();
            if (!a.Equals("Disabled", StringComparison.OrdinalIgnoreCase) &&
                !a.Equals("Software", StringComparison.OrdinalIgnoreCase) &&
                !a.Equals("Hardware", StringComparison.OrdinalIgnoreCase))
            {
                return new OptimizationValidationOutcome(
                    false,
                    OptimizationErrorCodes.OptUnsupportedSetting,
                    $"ASTC mode '{a}' is unsupported.",
                    instance);
            }
        }

        return new OptimizationValidationOutcome(true, null, null, instance);
    }

    public static IReadOnlyList<OptimizationPreviewDiffItemDto> ComputeDiff(
        EmulatorInstanceConfigurationDto current,
        OptimizationTargetSettingsDto target,
        IReadOnlyList<EmulatorSettingDescriptorDto> schema)
    {
        var items = new List<OptimizationPreviewDiffItemDto>();

        void Add(string key, string label, string before, string after)
        {
            var desc = schema.FirstOrDefault(s => string.Equals(s.Key, key, StringComparison.OrdinalIgnoreCase));
            var supported = desc?.Supported ?? true;
            items.Add(new OptimizationPreviewDiffItemDto(
                Key: key,
                Label: label,
                BeforeValue: before,
                AfterValue: after,
                Changed: !string.Equals(before, after, StringComparison.Ordinal),
                Supported: supported,
                Reason: supported ? null : desc?.UnsupportedReason));
        }

        if (target.CpuCores.HasValue)
        {
            Add("cpuCores", "CPU Cores", current.CpuCores.ToString(), target.CpuCores.Value.ToString());
        }

        if (target.RamMb.HasValue)
        {
            Add("ramMb", "RAM Allocation (MB)", current.RamMb.ToString(), target.RamMb.Value.ToString());
        }

        if (target.FpsTarget.HasValue)
        {
            Add("fpsTarget", "FPS Ceiling", current.FpsTarget.ToString(), target.FpsTarget.Value.ToString());
        }

        if (target.ResolutionWidth.HasValue && target.ResolutionHeight.HasValue)
        {
            Add("resolution", "Resolution", $"{current.ResolutionWidth}x{current.ResolutionHeight}",
                $"{target.ResolutionWidth.Value}x{target.ResolutionHeight.Value}");
        }

        if (target.Dpi.HasValue)
        {
            Add("dpi", "Display DPI", current.Dpi.ToString(), target.Dpi.Value.ToString());
        }

        if (!string.IsNullOrWhiteSpace(target.GraphicsRenderer))
        {
            var normalized = BluestacksConfDocument.MapRendererFromConf(
                BluestacksConfDocument.MapRendererToConf(target.GraphicsRenderer));
            Add("graphicsRenderer", "Graphics Renderer", current.GraphicsRenderer, normalized);
        }

        if (target.VsyncEnabled.HasValue)
        {
            Add("vsyncEnabled", "VSync", current.VsyncEnabled.ToString().ToLowerInvariant(),
                target.VsyncEnabled.Value.ToString().ToLowerInvariant());
        }

        if (!string.IsNullOrWhiteSpace(target.AstcTextureMode))
        {
            var normalized = BluestacksConfDocument.MapAstcFromConf(
                BluestacksConfDocument.MapAstcToConf(target.AstcTextureMode));
            Add("astcTextureMode", "ASTC Decoding", current.AstcTextureMode, normalized);
        }

        return items;
    }

    private static OptimizationValidationOutcome FailRange(string message, EmulatorInstanceConfigurationDto instance) =>
        new(false, OptimizationErrorCodes.OptOutOfRange, message, instance);
}
