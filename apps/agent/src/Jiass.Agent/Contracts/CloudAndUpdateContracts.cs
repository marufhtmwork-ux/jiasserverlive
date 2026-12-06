namespace Jiass.Agent.Contracts;

public static class CloudAndUpdateErrorCodes
{
    public const string LicCloudUnavailable = "LIC_CLOUD_UNAVAILABLE";
    public const string LicNotFound = "LIC_NOT_FOUND";
    public const string LicExpired = "LIC_EXPIRED";
    public const string LicRevoked = "LIC_REVOKED";
    public const string LicDeviceLimitReached = "LIC_DEVICE_LIMIT_REACHED";

    public const string UpdInvalidSignature = "UPD_INVALID_SIGNATURE";
    public const string UpdHashMismatch = "UPD_HASH_MISMATCH";
    public const string UpdDowngradeBlocked = "UPD_DOWNGRADE_BLOCKED";
    public const string UpdIncompatibleOs = "UPD_INCOMPATIBLE_OS";
}

public sealed record AgentLicenseStatusDto(
    string Status,
    string? MaskedKey,
    string? PlanName,
    string? DeviceId,
    string? ExpiresAt,
    string? LeaseExpiresAt,
    bool LeaseVerifiedOffline,
    string? LastVerifiedAt,
    string CloudBaseUrl,
    string? LastError);

public sealed record ActivateLicenseKeyRequestDto(
    string LicenseKey,
    bool Confirmed = false);

public sealed record SyncLicenseRequestDto(
    bool Confirmed = false);

public sealed record DeactivateLicenseRequestDto(
    bool Confirmed = false);

public sealed record AgentUpdateManifestDto(
    string Version,
    string Channel,
    string FileName,
    double FileSizeMb,
    string DownloadUrl,
    string Sha256Checksum,
    string SignatureBase64,
    string SignatureAlgorithm,
    string MinOsVersion,
    string ReleaseNotes,
    bool IsMandatory,
    string? PublishedAt);

public sealed record AgentUpdateStatusDto(
    string CurrentVersion,
    string Channel,
    bool UpdateAvailable,
    AgentUpdateManifestDto? LatestRelease,
    bool SignatureVerified,
    bool HashVerified,
    bool CompatibilityOk,
    bool AuthenticodeSigned,
    string? StagedVersion,
    bool RollbackAvailable,
    string? LastCheckedAt,
    string? LastError);
