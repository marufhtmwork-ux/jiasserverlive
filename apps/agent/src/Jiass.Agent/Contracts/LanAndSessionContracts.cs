namespace Jiass.Agent.Contracts;

public static class Phase5ErrorCodes
{
    public const string NetLanDisabled = "NET_LAN_DISABLED";
    public const string NetNoValidInterface = "NET_NO_VALID_INTERFACE";
    public const string PairCodeInvalid = "PAIR_CODE_INVALID";
    public const string PairCodeExpired = "PAIR_CODE_EXPIRED";
    public const string PairLockedOut = "PAIR_LOCKED_OUT";
    public const string RateLimited = "RATE_LIMITED";
}

public sealed record NetworkAddressDto(
    string InterfaceName,
    string InterfaceType,
    string IpAddress,
    int Port,
    string ConnectionStatus,
    bool IsUsableForLan,
    bool IsPrimary,
    string? ExcludeReason,
    string? Url);

public sealed record NetworkStatusDto(
    bool LanEnabled,
    string BindMode,
    int Port,
    IReadOnlyList<string> BoundAddresses,
    IReadOnlyList<NetworkAddressDto> Interfaces,
    bool HttpsEnabled,
    string LastChangedAt);

public sealed record LanToggleRequestDto(bool Enabled);

public sealed record AgentSessionDto(
    bool Authenticated,
    string? ClientId,
    string? ClientType,
    string? DeviceLabel,
    bool CanManagePairing,
    bool CanControlProcesses,
    string? CsrfToken,
    string? ExpiresAt,
    bool LanEnabled);

public sealed record PairingCodeCreatedDto(
    string ChallengeId,
    string PairingCode,
    string ExpiresAt,
    string QrPayload,
    string? RecommendedLanUrl);

public sealed record PairingSubmitRequestDto(
    string? ChallengeId,
    string PairingCode,
    string DeviceLabel,
    string ClientType);

public sealed record PendingPairingApprovalDto(
    string ApprovalId,
    string DeviceLabel,
    string ClientType,
    string RemoteIp,
    string BrowserSummary,
    string RequestedAt,
    string ExpiresAt);

public sealed record PairingRequestOutcomeDto(
    string ApprovalId,
    string Status,
    string ExpiresAt);

public sealed record PairedClientSummaryDto(
    string ClientId,
    string DeviceLabel,
    string ClientType,
    string BrowserSummary,
    string IpAddress,
    string PairedAt,
    string LastSeenAt,
    bool IsCurrent);

public sealed record ProcessConfirmRequestDto(bool Confirmed);

public sealed record LiveSystemTelemetryDto(
    double CpuPercent,
    long RamUsedMb,
    long RamTotalMb,
    long RamAvailableMb,
    int MemoryLoadPercent,
    bool GpuSupported,
    double? GpuPercent,
    long? GpuVramUsedMb,
    long? GpuVramTotalMb,
    string SampledAt);

public sealed record TelemetrySnapshotPayloadDto(
    AgentStatusResponse AgentStatus,
    LiveSystemTelemetryDto System,
    EmulatorCatalogDto Emulators,
    NetworkStatusDto Network);

public sealed record TelemetryWsEventDto(
    string Type,
    string Timestamp,
    object? Data);
