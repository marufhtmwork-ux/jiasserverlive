using System.Text;
using System.Text.RegularExpressions;
using Jiass.Agent.Contracts;

namespace Jiass.Agent.Emulators.Configuration;

public sealed partial class BluestacksConfDocument
{
    private readonly List<string> _lines;
    private readonly Dictionary<string, int> _keyToLineIndex = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _values = new(StringComparer.Ordinal);

    [GeneratedRegex(@"^([A-Za-z0-9_.\-]+)\s*=\s*""(.*)""\s*$", RegexOptions.CultureInvariant)]
    private static partial Regex QuotedEntryRegex();

    [GeneratedRegex(@"^([A-Za-z0-9_.\-]+)\s*=\s*(.+?)\s*$", RegexOptions.CultureInvariant)]
    private static partial Regex UnquotedEntryRegex();

    [GeneratedRegex(@"^bst\.instance\.([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_.]+)$", RegexOptions.CultureInvariant)]
    private static partial Regex InstanceKeyRegex();

    [GeneratedRegex(@"^[A-Za-z0-9_-]{1,64}$", RegexOptions.CultureInvariant)]
    private static partial Regex ValidInstanceIdRegex();

    private BluestacksConfDocument(List<string> lines)
    {
        _lines = lines;
        for (var i = 0; i < _lines.Count; i++)
        {
            var raw = _lines[i];
            if (string.IsNullOrWhiteSpace(raw) || raw.TrimStart().StartsWith('#'))
            {
                continue;
            }

            var quoted = QuotedEntryRegex().Match(raw);
            if (quoted.Success)
            {
                var key = quoted.Groups[1].Value;
                _keyToLineIndex[key] = i;
                _values[key] = quoted.Groups[2].Value;
                continue;
            }

            var unquoted = UnquotedEntryRegex().Match(raw);
            if (unquoted.Success)
            {
                var key = unquoted.Groups[1].Value;
                _keyToLineIndex[key] = i;
                _values[key] = unquoted.Groups[2].Value.Trim('"');
            }
        }
    }

    public static BluestacksConfDocument Parse(string content)
    {
        var normalized = (content ?? string.Empty).Replace("\r\n", "\n");
        var lines = normalized.Split('\n').ToList();
        return new BluestacksConfDocument(lines);
    }

    public static bool IsValidInstanceId(string? instanceId) =>
        !string.IsNullOrWhiteSpace(instanceId) && ValidInstanceIdRegex().IsMatch(instanceId);

    public IReadOnlyDictionary<string, string> Values => _values;

    public string? GetValue(string key) =>
        _values.TryGetValue(key, out var val) ? val : null;

    public void SetValue(string key, string value)
    {
        var safeVal = value.Replace("\"", string.Empty).Replace("\r", string.Empty).Replace("\n", string.Empty);
        var rendered = $"{key}=\"{safeVal}\"";
        _values[key] = safeVal;

        if (_keyToLineIndex.TryGetValue(key, out var lineIdx))
        {
            _lines[lineIdx] = rendered;
        }
        else
        {
            _keyToLineIndex[key] = _lines.Count;
            _lines.Add(rendered);
        }
    }

    public IReadOnlyList<EmulatorInstanceConfigurationDto> ReadInstances()
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);

        if (_values.TryGetValue("bst.installed_images", out var installedRaw) && !string.IsNullOrWhiteSpace(installedRaw))
        {
            foreach (var token in installedRaw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (IsValidInstanceId(token))
                {
                    ids.Add(token);
                }
            }
        }

        foreach (var key in _values.Keys)
        {
            var m = InstanceKeyRegex().Match(key);
            if (m.Success)
            {
                ids.Add(m.Groups[1].Value);
            }
        }

        var instances = new List<EmulatorInstanceConfigurationDto>();
        foreach (var id in ids.OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
        {
            var prefix = $"bst.instance.{id}.";
            var displayName = GetValue($"{prefix}display_name") ?? id;
            var cpuCores = ParseInt(GetValue($"{prefix}cpus"), fallback: 4);
            var ramMb = ParseInt(GetValue($"{prefix}ram"), fallback: 4096);
            var maxFps = ParseInt(GetValue($"{prefix}max_fps"), fallback: 60);
            var enableHighFps = ParseBool(GetValue($"{prefix}enable_high_fps"));
            var fbWidth = ParseInt(GetValue($"{prefix}fb_width"), fallback: 1600);
            var fbHeight = ParseInt(GetValue($"{prefix}fb_height"), fallback: 900);
            var dpi = ParseInt(GetValue($"{prefix}dpi"), fallback: 240);
            var renderer = MapRendererFromConf(GetValue($"{prefix}graphics_renderer"));
            var vsync = ParseBool(GetValue($"{prefix}enable_vsync"));
            var astc = MapAstcFromConf(GetValue($"{prefix}astc_decoding_mode"));
            var vulkanSupported = ParseBool(GetValue($"{prefix}vulkan_supported"));

            instances.Add(new EmulatorInstanceConfigurationDto(
                InstanceId: id,
                DisplayName: displayName,
                CpuCores: cpuCores,
                RamMb: ramMb,
                FpsTarget: maxFps,
                EnableHighFps: enableHighFps,
                ResolutionWidth: fbWidth,
                ResolutionHeight: fbHeight,
                Dpi: dpi,
                GraphicsRenderer: renderer,
                VsyncEnabled: vsync,
                AstcTextureMode: astc,
                VulkanSupported: vulkanSupported));
        }

        return instances;
    }

    public void ApplyInstanceSettings(string instanceId, OptimizationTargetSettingsDto settings)
    {
        if (!IsValidInstanceId(instanceId))
        {
            throw new ArgumentException("Invalid emulator instance identifier.", nameof(instanceId));
        }

        var prefix = $"bst.instance.{instanceId}.";

        if (settings.CpuCores.HasValue)
        {
            SetValue($"{prefix}cpus", settings.CpuCores.Value.ToString());
        }

        if (settings.RamMb.HasValue)
        {
            SetValue($"{prefix}ram", settings.RamMb.Value.ToString());
        }

        if (settings.FpsTarget.HasValue)
        {
            SetValue($"{prefix}max_fps", settings.FpsTarget.Value.ToString());
            SetValue($"{prefix}enable_high_fps", settings.FpsTarget.Value > 60 ? "1" : "0");
        }

        if (settings.ResolutionWidth.HasValue)
        {
            SetValue($"{prefix}fb_width", settings.ResolutionWidth.Value.ToString());
        }

        if (settings.ResolutionHeight.HasValue)
        {
            SetValue($"{prefix}fb_height", settings.ResolutionHeight.Value.ToString());
        }

        if (settings.Dpi.HasValue)
        {
            SetValue($"{prefix}dpi", settings.Dpi.Value.ToString());
        }

        if (!string.IsNullOrWhiteSpace(settings.GraphicsRenderer))
        {
            SetValue($"{prefix}graphics_renderer", MapRendererToConf(settings.GraphicsRenderer));
        }

        if (settings.VsyncEnabled.HasValue)
        {
            SetValue($"{prefix}enable_vsync", settings.VsyncEnabled.Value ? "1" : "0");
        }

        if (!string.IsNullOrWhiteSpace(settings.AstcTextureMode))
        {
            SetValue($"{prefix}astc_decoding_mode", MapAstcToConf(settings.AstcTextureMode));
        }
    }

    public string Serialize()
    {
        var sb = new StringBuilder();
        for (var i = 0; i < _lines.Count; i++)
        {
            sb.Append(_lines[i]);
            if (i < _lines.Count - 1)
            {
                sb.Append('\n');
            }
        }
        return sb.ToString();
    }

    public static string MapRendererFromConf(string? raw) =>
        raw?.Trim().ToLowerInvariant() switch
        {
            "dx" or "directx" => "DirectX",
            "vl" or "vulkan" => "Vulkan",
            _ => "OpenGL"
        };

    public static string MapRendererToConf(string display) =>
        display.Trim().ToLowerInvariant() switch
        {
            "directx" or "dx" => "dx",
            "vulkan" or "vl" => "vl",
            _ => "gl"
        };

    public static string MapAstcFromConf(string? raw) =>
        raw?.Trim().ToLowerInvariant() switch
        {
            "disabled" => "Disabled",
            "hardware" => "Hardware",
            _ => "Software"
        };

    public static string MapAstcToConf(string display) =>
        display.Trim().ToLowerInvariant() switch
        {
            "disabled" => "disabled",
            "hardware" => "hardware",
            _ => "software"
        };

    private static int ParseInt(string? raw, int fallback) =>
        int.TryParse(raw, out var val) ? val : fallback;

    private static bool ParseBool(string? raw) =>
        string.Equals(raw?.Trim(), "1", StringComparison.Ordinal) ||
        string.Equals(raw?.Trim(), "true", StringComparison.OrdinalIgnoreCase);
}
