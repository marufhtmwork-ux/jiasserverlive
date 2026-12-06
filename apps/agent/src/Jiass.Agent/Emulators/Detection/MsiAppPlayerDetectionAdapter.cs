using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;

namespace Jiass.Agent.Emulators.Detection;

public sealed class MsiAppPlayerDetectionAdapter : IEmulatorDetectionAdapter
{
    private static readonly string[] ProductRegistryKeys =
    [
        @"SOFTWARE\BlueStacks_msi5",
        @"SOFTWARE\BlueStacks_msi2",
        @"SOFTWARE\MSI App Player"
    ];

    private static readonly string[] KnownInstallFolderNames =
    [
        "BlueStacks_msi5",
        "BlueStacks_msi2",
        "MSI App Player"
    ];

    private readonly IRegistryReader _registry;
    private readonly IFileSystemReader _fileSystem;
    private readonly IExecutableMetadataReader _metadata;

    public MsiAppPlayerDetectionAdapter(
        IRegistryReader registry,
        IFileSystemReader fileSystem,
        IExecutableMetadataReader metadata)
    {
        _registry = registry;
        _fileSystem = fileSystem;
        _metadata = metadata;
    }

    public string ProductType => EmulatorProductTypes.MsiAppPlayer;

    public AdapterDetectionResult DetectInstallations(DateTimeOffset detectedAtUtc)
    {
        var candidates = new Dictionary<string, CandidateAccumulator>(StringComparer.OrdinalIgnoreCase);
        var warnings = new List<string>();
        var anyAccessDenied = false;

        EmulatorDetectionHelpers.InspectRegistryPaths(
            _registry,
            ProductRegistryKeys,
            IsMsiUninstallEntry,
            candidates,
            _fileSystem,
            warnings,
            ref anyAccessDenied,
            path => false);

        foreach (var knownDir in EmulatorDetectionHelpers.BuildCandidateProgramPaths(KnownInstallFolderNames))
        {
            var normalized = _fileSystem.TryNormalizeFullPath(knownDir);
            if (normalized is null)
            {
                continue;
            }

            if (_fileSystem.DirectoryExists(normalized))
            {
                var candidate = EmulatorDetectionHelpers.GetOrCreateCandidate(candidates, normalized);
                candidate.AddEvidence("install_directory", "Known MSI App Player installation directory present", 15);
            }
        }

        var hasConfigDirectory = EmulatorDetectionHelpers.BuildCandidateDataPaths(KnownInstallFolderNames)
            .Any(_fileSystem.DirectoryExists);

        var installations = new List<DetectedEmulatorDto>();
        foreach (var candidate in candidates.Values)
        {
            if (hasConfigDirectory)
            {
                candidate.AddEvidence("config_directory", "MSI App Player ProgramData configuration directory present", 10);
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

        var companionMeta = _metadata.ReadMetadata(Path.Combine(candidate.InstallPath, "HD-ComRegistrar.exe"));

        if (meta.Exists)
        {
            candidate.AddEvidence("executable_exists", "HD-Player.exe verified inside candidate installation directory", 20);

            if (HasMsiSpecificMetadata(meta) || HasMsiSpecificMetadata(companionMeta))
            {
                candidate.AddEvidence(
                    "file_metadata",
                    "Executable FileDescription/ProductName matches MSI App Player",
                    25);
            }
            else if (IsSharedBlueStacksOemMetadata(meta) && IsMsiPathOrRegistry(candidate))
            {
                candidate.AddEvidence(
                    "file_metadata",
                    "OEM BlueStack Systems / now.gg binary correlated with MSI App Player directory/registry",
                    20);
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

        // Prevent non-MSI generic directories from claiming MSI App Player without MSI signal.
        var hasMsiIdentitySignal =
            HasMsiSpecificMetadata(meta) ||
            HasMsiSpecificMetadata(companionMeta) ||
            IsMsiPathOrRegistry(candidate);

        if (!hasMsiIdentitySignal)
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

        var displayName = candidate.DisplayName switch
        {
            { Length: > 0 } name when name.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase) =>
                name.Replace(" Engine", "", StringComparison.OrdinalIgnoreCase).Trim(),
            _ => "MSI App Player"
        };

        return new DetectedEmulatorDto(
            EmulatorId: EmulatorDetectionHelpers.ComputeEmulatorId(ProductType, candidate.InstallPath),
            ProductType: ProductType,
            DisplayName: displayName,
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

    private static bool IsMsiUninstallEntry(string keyName, Dictionary<string, string?> values)
    {
        var displayName = values.GetValueOrDefault("DisplayName") ?? string.Empty;
        return keyName.Contains("_msi", StringComparison.OrdinalIgnoreCase) ||
               displayName.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsMsiPathOrRegistry(CandidateAccumulator candidate) =>
        candidate.InstallPath.Contains("BlueStacks_msi", StringComparison.OrdinalIgnoreCase) ||
        candidate.InstallPath.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase) ||
        (candidate.DisplayName?.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase) ?? false) ||
        candidate.Evidence.Any(e => e.Detail.Contains("msi", StringComparison.OrdinalIgnoreCase));

    private static bool HasMsiSpecificMetadata(ExecutableMetadataResult meta) =>
        (meta.FileDescription?.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase) ?? false) ||
        (meta.ProductName?.Contains("MSI App Player", StringComparison.OrdinalIgnoreCase) ?? false) ||
        (meta.CompanyName?.Contains("Micro-Star", StringComparison.OrdinalIgnoreCase) ?? false);

    private static bool IsSharedBlueStacksOemMetadata(ExecutableMetadataResult meta) =>
        (meta.CompanyName?.Contains("BlueStack", StringComparison.OrdinalIgnoreCase) ?? false) ||
        (meta.CompanyName?.Contains("now.gg", StringComparison.OrdinalIgnoreCase) ?? false);

    private static bool IsTrustedPublisher(string? publisher) =>
        !string.IsNullOrWhiteSpace(publisher) &&
        (publisher.Contains("Now.gg", StringComparison.OrdinalIgnoreCase) ||
         publisher.Contains("BlueStack", StringComparison.OrdinalIgnoreCase) ||
         publisher.Contains("Micro-Star", StringComparison.OrdinalIgnoreCase) ||
         publisher.Contains("MSI", StringComparison.OrdinalIgnoreCase));
}
