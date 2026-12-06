namespace Jiass.Agent.Contracts;

public static class EmulatorProductTypes
{
    public const string BlueStacks = "bluestacks";
    public const string MsiAppPlayer = "msi";
    public const string Unknown = "unknown";
}

public static class EmulatorDetectionStatuses
{
    public const string Detected = "Detected";
    public const string Running = "Running";
    public const string Stopped = "Stopped";
    public const string UnsupportedVersion = "UnsupportedVersion";
    public const string Unknown = "Unknown";
    public const string AccessDenied = "AccessDenied";
}

public sealed record DetectionEvidenceDto(
    string Source,
    string Detail,
    int Weight);

public sealed record EmulatorProcessDto(
    int ProcessId,
    string ProcessName,
    string ExecutablePath,
    string? StartTime,
    int SessionId,
    bool HasMainWindow,
    bool IsResponding,
    string? EmulatorId,
    string ProductType,
    string ClassificationReason);

public sealed record DetectedEmulatorCapabilitiesDto(
    bool SupportsStart,
    bool SupportsGracefulShutdown,
    bool SupportsRestart,
    string? StartBlockedReason,
    string? ShutdownBlockedReason,
    string? RestartBlockedReason);

public sealed record DetectedEmulatorDto(
    string EmulatorId,
    string ProductType,
    string DisplayName,
    string InstallPath,
    string ExecutablePath,
    string? Version,
    string? Publisher,
    string DetectionStatus,
    string RunningStatus,
    int? ProcessId,
    string? ProcessStartTime,
    string Confidence,
    int ConfidenceScore,
    IReadOnlyList<DetectionEvidenceDto> Evidence,
    DetectedEmulatorCapabilitiesDto Capabilities,
    IReadOnlyList<EmulatorProcessDto> Processes,
    string LastDetectedAt);

public sealed record EmulatorCatalogDto(
    IReadOnlyList<DetectedEmulatorDto> Emulators,
    IReadOnlyList<EmulatorProcessDto> UnmatchedProcesses,
    bool CacheHit,
    bool RefreshInProgress,
    IReadOnlyList<string> PartialFailures,
    string LastDetectedAt);

public sealed record EmulatorProcessOperationResultDto(
    string EmulatorId,
    string Operation,
    bool Executed,
    string Outcome,
    string Message,
    IReadOnlyList<int> AffectedProcessIds,
    string Timestamp);
