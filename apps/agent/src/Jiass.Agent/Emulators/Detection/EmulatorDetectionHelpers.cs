using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Microsoft.Win32;

namespace Jiass.Agent.Emulators.Detection;

public sealed record AdapterDetectionResult(
    IReadOnlyList<DetectedEmulatorDto> Installations,
    IReadOnlyList<string> Warnings,
    bool EncounteredAccessDenied);

public interface IEmulatorDetectionAdapter
{
    string ProductType { get; }
    AdapterDetectionResult DetectInstallations(DateTimeOffset detectedAtUtc);
}

internal sealed class CandidateAccumulator
{
    public required string InstallPath { get; init; }
    public string? DisplayName { get; set; }
    public string? Version { get; set; }
    public string? Publisher { get; set; }
    public bool HasRegistryInstallEvidence { get; set; }
    public bool HasAccessDenied { get; set; }
    public List<DetectionEvidenceDto> Evidence { get; } = [];

    public void AddEvidence(string source, string detail, int weight)
    {
        if (!Evidence.Any(e =>
                string.Equals(e.Source, source, StringComparison.Ordinal) &&
                string.Equals(e.Detail, detail, StringComparison.Ordinal)))
        {
            Evidence.Add(new DetectionEvidenceDto(source, detail, weight));
        }
    }
}

public static partial class EmulatorDetectionHelpers
{
    [GeneratedRegex(@"^([A-Za-z]:\\Users\\)([^\\]+)(\\.*)?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UserProfilePathRegex();

    [GeneratedRegex(@"^[a-z0-9_-]{3,64}$", RegexOptions.CultureInvariant)]
    private static partial Regex EmulatorIdRegex();

    public static bool IsValidEmulatorId(string? id) =>
        !string.IsNullOrWhiteSpace(id) && EmulatorIdRegex().IsMatch(id);

    public static string ComputeEmulatorId(string productType, string canonicalInstallPath)
    {
        var input = $"{productType.ToLowerInvariant()}|{canonicalInstallPath.ToLowerInvariant()}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        var shortHex = Convert.ToHexString(hash[..4]).ToLowerInvariant();
        return $"{productType}-{shortHex}";
    }

    public static (string Confidence, int Score) ComputeConfidence(IReadOnlyCollection<DetectionEvidenceDto> evidence)
    {
        var score = Math.Clamp(evidence.Sum(e => e.Weight), 0, 100);
        var level = score switch
        {
            >= 70 => "high",
            >= 45 => "medium",
            >= 15 => "low",
            _ => "none"
        };
        return (level, score);
    }

    public static bool TryParseMajorVersion(string? version, out int major)
    {
        major = 0;
        if (string.IsNullOrWhiteSpace(version))
        {
            return false;
        }

        var parts = version.Trim().Split('.', '-', ' ');
        return parts.Length > 0 && int.TryParse(parts[0], out major) && major >= 0;
    }

    public static string SanitizePathForLog(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return string.Empty;
        }

        return UserProfilePathRegex().Replace(path, "$1[USER]$3");
    }

    internal static CandidateAccumulator GetOrCreateCandidate(
        IDictionary<string, CandidateAccumulator> map,
        string normalizedInstallPath)
    {
        if (!map.TryGetValue(normalizedInstallPath, out var existing))
        {
            existing = new CandidateAccumulator { InstallPath = normalizedInstallPath };
            map[normalizedInstallPath] = existing;
        }

        return existing;
    }

    internal static void InspectRegistryPaths(
        IRegistryReader registry,
        string[] productSubKeys,
        Func<string, Dictionary<string, string?>, bool> isProductUninstallMatch,
        IDictionary<string, CandidateAccumulator> candidates,
        IFileSystemReader fileSystem,
        List<string> warnings,
        ref bool anyAccessDenied,
        Func<string?, bool> isPathExcluded)
    {
        var hives = new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser };
        var views = new[] { RegistryView.Registry64, RegistryView.Registry32 };

        foreach (var hive in hives)
        {
            foreach (var view in views)
            {
                foreach (var keyPath in productSubKeys)
                {
                    var keyResult = registry.ReadValues(hive, view, keyPath);
                    if (keyResult.AccessDenied)
                    {
                        anyAccessDenied = true;
                        warnings.Add($"Registry access denied: {hive}\\{keyPath}");
                        continue;
                    }

                    if (!keyResult.Exists)
                    {
                        continue;
                    }

                    keyResult.Values.TryGetValue("InstallDir", out var installDir);
                    installDir ??= keyResult.Values.GetValueOrDefault("InstallLocation");
                    var normalized = fileSystem.TryNormalizeFullPath(installDir);
                    if (normalized is null || isPathExcluded(normalized))
                    {
                        continue;
                    }

                    var candidate = GetOrCreateCandidate(candidates, normalized);
                    candidate.HasRegistryInstallEvidence = true;
                    candidate.Version ??= keyResult.Values.GetValueOrDefault("Version")
                                          ?? keyResult.Values.GetValueOrDefault("EngineVersion");
                    candidate.AddEvidence(
                        "registry_product",
                        $"Matched product registry key {hive}\\{keyPath}",
                        30);
                }

                const string uninstallRoot = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
                var subKeys = registry.GetSubKeyNames(hive, view, uninstallRoot);
                if (subKeys.AccessDenied)
                {
                    anyAccessDenied = true;
                    warnings.Add($"Registry uninstall enumeration access denied ({hive}, {view}).");
                    continue;
                }

                foreach (var childName in subKeys.SubKeyNames)
                {
                    var fullSubKey = $"{uninstallRoot}\\{childName}";
                    var entry = registry.ReadValues(hive, view, fullSubKey);
                    if (entry.AccessDenied)
                    {
                        anyAccessDenied = true;
                        warnings.Add($"Registry uninstall key access denied: {childName}");
                        continue;
                    }

                    if (!entry.Exists)
                    {
                        continue;
                    }

                    var valuesDict = new Dictionary<string, string?>(entry.Values, StringComparer.OrdinalIgnoreCase);
                    if (!isProductUninstallMatch(childName, valuesDict))
                    {
                        continue;
                    }

                    var candidateDir = valuesDict.GetValueOrDefault("InstallLocation");
                    if (string.IsNullOrWhiteSpace(candidateDir))
                    {
                        var icon = valuesDict.GetValueOrDefault("DisplayIcon");
                        if (!string.IsNullOrWhiteSpace(icon))
                        {
                            var cleanedIcon = icon.Split(',')[0].Trim().Trim('"');
                            candidateDir = Path.GetDirectoryName(cleanedIcon);
                        }
                    }

                    var normalized = fileSystem.TryNormalizeFullPath(candidateDir);
                    if (normalized is null || isPathExcluded(normalized))
                    {
                        continue;
                    }

                    var candidate = GetOrCreateCandidate(candidates, normalized);
                    candidate.HasRegistryInstallEvidence = true;
                    candidate.DisplayName ??= valuesDict.GetValueOrDefault("DisplayName");
                    candidate.Version ??= valuesDict.GetValueOrDefault("DisplayVersion");
                    candidate.Publisher ??= valuesDict.GetValueOrDefault("Publisher");
                    candidate.AddEvidence(
                        "registry_uninstall",
                        $"Matched uninstall entry '{childName}' ({candidate.DisplayName ?? "unnamed"})",
                        35);
                }
            }
        }
    }

    internal static string[] BuildCandidateProgramPaths(params string[] relativeFolderNames)
    {
        var roots = new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
        };

        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var root in roots)
        {
            if (string.IsNullOrWhiteSpace(root))
            {
                continue;
            }

            foreach (var folder in relativeFolderNames)
            {
                paths.Add(Path.Combine(root, folder));
            }
        }

        return paths.ToArray();
    }

    internal static string[] BuildCandidateDataPaths(params string[] relativeFolderNames)
    {
        var roots = new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
        };

        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var root in roots)
        {
            if (string.IsNullOrWhiteSpace(root))
            {
                continue;
            }

            foreach (var folder in relativeFolderNames)
            {
                paths.Add(Path.Combine(root, folder));
            }
        }

        return paths.ToArray();
    }
}
