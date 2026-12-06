using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;

namespace Jiass.Agent.Emulators.Detection;

public sealed class BlueStacksDetectionAdapter : IEmulatorDetectionAdapter
{
    private static readonly string[] ProductRegistryKeys =
    [
        @"SOFTWARE\BlueStacks_nxt",
        @"SOFTWARE\BlueStacks_bgp64",
        @"SOFTWARE\BlueStacks"
    ];

    private static readonly string[] KnownInstallFolderNames =
    [
        "BlueStacks_nxt",
        "BlueStacks_bgp64",
        "BlueStacks"
    ];

    private readonly IRegistryReader _registry;
    private readonly IFileSystemReader _fileSystem;
    private readonly IExecutableMetadataReader _metadata;

    public BlueStacksDetectionAdapter(
        IRegistryReader registry,
        IFileSystemReader fileSystem,
        IExecutableMetadataReader metadata)
    {
        _registry = registry;
        _fileSystem = fileSystem;
        _metadata = metadata;
    }

    public string ProductType => EmulatorProductTypes.BlueStacks;

    public AdapterDetectionResult DetectInstallations(DateTimeOffset detectedAtUtc)
    {
        var candidates = new Dictionary<string, CandidateAccumulator>(StringComparer.OrdinalIgnoreCase);
        var warnings = new List<string>();
        var anyAccessDenied = false;

        EmulatorDetectionHelpers.InspectRegistryPaths(
            _registry,
            ProductRegistryKeys,
            IsBlueStacksUninstallEntry,
            candidates,
            _fileSystem,
            warnings,
            ref anyAccessDenied,
            IsMsiSpecificPath);

        foreach (var knownDir in EmulatorDetectionHelpers.BuildCandidateProgramPaths(KnownInstallFolderNames))
        {
            var normalized = _fileSystem.TryNormalizeFullPath(knownDir);
            if (normalized is null || IsMsiSpecificPath(normalized))
            {
                continue;
            }

            if (_fileSystem.DirectoryExists(normalized))
            {
                var candidate = EmulatorDetectionHelpers.GetOrCreateCandidate(candidates, normalized);
                candidate.AddEvidence("install_directory", "Known BlueStacks installation directory present", 15);
            }
        }

        var hasConfigDirectory = EmulatorDetectionHelpers.BuildCandidateDataPaths(KnownInstallFolderNames)
            .Any(_fileSystem.DirectoryExists);

        var installations = new List<DetectedEmulatorDto>();
        foreach (var candidate in candidates.Values)
        {
            if (hasConfigDirectory)
            {
                candidate.AddEvidence("config_directory", "BlueStacks ProgramData configuration directory present", 10);
            }

            var evaluated = EvaluateCandidate(candidate, detectedAtUtc, ref anyAccessDenied, warnings);
            if (evaluated is not null)
            {
                installations.Add(evaluated);
            }
        }

        return new AdapterDetectionResult(installations, warnings, anyAccessDenied);
    }

    private DetectedEmulatorDto? EvaluateCandidate(
        CandidateAccumulator candidate,
        DateTimeOffset detectedAtUtc,
        ref bool anyAccessDenied,
        List<string> warnings)
    {
        var dirExists = _fileSystem.DirectoryExists(candidate.InstallPath);
        var exePath = Path.Combine(candidate.InstallPath, "HD-Player.exe");
        var meta = _metadata.ReadMetadata(exePath);

        if (meta.AccessDenied)
        {
            anyAccessDenied = true;
            candidate.HasAccessDenied = true;
            warnings.Add($"Executable metadata access denied at {EmulatorDetectionHelpers.SanitizePathForLog(exePath)}");
        }

        // If metadata explicitly identifies MSI App Player, reject from BlueStacks adapter!
        if (meta.Exists && IsMsiMetadata(meta))
        {
            return null;
        }

        if (meta.Exists)
        {
            candidate.AddEvidence("executable_exists", "HD-Player.exe verified inside candidate installation directory", 20);

            if (IsBlueStacksVendorMetadata(meta))
            {
                candidate.AddEvidence("file_metadata", "Executable ProductName/CompanyName matches BlueStacks / now.gg", 25);
            }

            if (meta.HasEmbeddedSignature && IsTrustedPublisher(meta.AuthenticodePublisher))
            {
                candidate.AddEvidence("digital_signature", $"Authenticode signer verified: {meta.AuthenticodePublisher}", 15);
            }

            candidate.Version ??= !string.IsNullOrWhiteSpace(meta.ProductVersion) ? meta.ProductVersion : meta.FileVersion;
            candidate.Publisher ??= meta.AuthenticodePublisher ?? meta.CompanyName;
        }
        else if (!dirExists && !candidate.HasRegistryInstallEvidence)
        {
            return null;
        }

        var (confidence, score) = EmulatorDetectionHelpers.ComputeConfidence(candidate.Evidence);
        var hasValidExe = meta.Exists && !meta.AccessDenied;

        string detectionStatus;
        if (candidate.HasAccessDenied || meta.AccessDenied)
        {
            detectionStatus = EmulatorDetectionStatuses.AccessDenied;
        }
        else if (!hasValidExe || score < 55)
        {
            detectionStatus = EmulatorDetectionStatuses.Unknown;
        }
        else if (EmulatorDetectionHelpers.TryParseMajorVersion(candidate.Version, out var major) && major < 4)
        {
            detectionStatus = EmulatorDetectionStatuses.UnsupportedVersion;
        }
        else
        {
            detectionStatus = EmulatorDetectionStatuses.Detected;
        }

        var normalizedDisplayName = candidate.DisplayName switch
        {
            { Length: > 0 } name when name.Contains("BlueStacks", StringComparison.OrdinalIgnoreCase) =>
                candidate.InstallPath.Contains("BlueStacks_nxt", StringComparison.OrdinalIgnoreCase) &&
                !name.Contains('5')
                    ? "BlueStacks 5"
                    : name,
            _ => "BlueStacks"
        };

        return new DetectedEmulatorDto(
            EmulatorId: EmulatorDetectionHelpers.ComputeEmulatorId(ProductType, candidate.InstallPath),
            ProductType: ProductType,
            DisplayName: normalizedDisplayName,
            InstallPath: candidate.InstallPath,
            ExecutablePath: exePath,
            Version: candidate.Version,
            Publisher: candidate.Publisher,
            DetectionStatus: detectionStatus,
            RunningStatus: "stopped",
            ProcessId: null,
            ProcessStartTime: null,
            Confidence: confidence,
            ConfidenceScore: score,
            Evidence: candidate.Evidence,
            Capabilities: new DetectedEmulatorCapabilitiesDto(false, false, false, "Pending host policy evaluation", "Pending host policy evaluation", "Pending host policy evaluation"),
            Processes: [],
            LastDetectedAt: detectedAtUtc.ToString("O"));
    }

    private static bool IsBlueStacksUninstallEntry(string keyName, Dictionary<string, string?> values)
    {
        if (keyName.Contains("_msi", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var displayName = values.GetValueOrDefault("DisplayName") ?? string.Empty;
        if (displayName.Contains("MSI", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        return keyName.StartsWith("BlueStacks", StringComparison.OrdinalIgnoreCase) ||
               displayName.Contains("BlueStacks", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsMsiSpecificPath(string? path) =>
        !string.IsNullOrWhiteSpace(path) &&
        (path.Contains("BlueStacks_msi", StringComparison.OrdinalIgnoreCase) ||
         path.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase));

    private static bool IsMsiMetadata(ExecutableMetadataResult meta) =>
        (meta.FileDescription?.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase) ?? false) ||
        (meta.ProductName?.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase) ?? false);

    private static bool IsBlueStacksVendorMetadata(ExecutableMetadataResult meta) =>
        (meta.ProductName?.Contains("BlueStacks", StringComparison.OrdinalIgnoreCase) ?? false) ||
        (meta.CompanyName?.Contains("BlueStack", StringComparison.OrdinalIgnoreCase) ?? false) ||
        (meta.CompanyName?.Contains("now.gg", StringComparison.OrdinalIgnoreCase) ?? false);

    private static bool IsTrustedPublisher(string? publisher) =>
        !string.IsNullOrWhiteSpace(publisher) &&
        (publisher.Contains("Now.gg", StringComparison.OrdinalIgnoreCase) ||
         publisher.Contains("BlueStack", StringComparison.OrdinalIgnoreCase));
}
