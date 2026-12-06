using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Security;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Services;

public sealed class AgentUpdateService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly AgentRuntimeState _runtimeState;
    private readonly AgentStoragePaths _storagePaths;
    private readonly ICloudApiClient _cloudClient;
    private readonly IOptions<AgentOptions> _options;
    private readonly ILogger<AgentUpdateService> _logger;
    private readonly object _gate = new();

    private AgentUpdateStatusDto _status;

    public AgentUpdateService(
        AgentRuntimeState runtimeState,
        AgentStoragePaths storagePaths,
        ICloudApiClient cloudClient,
        IOptions<AgentOptions> options,
        ILogger<AgentUpdateService> logger)
    {
        _runtimeState = runtimeState;
        _storagePaths = storagePaths;
        _cloudClient = cloudClient;
        _options = options;
        _logger = logger;

        var rollMarker = LoadRollbackVersion();
        _status = new AgentUpdateStatusDto(
            CurrentVersion: _runtimeState.AgentVersion,
            Channel: _options.Value.Cloud.UpdateChannel,
            UpdateAvailable: false,
            LatestRelease: null,
            SignatureVerified: false,
            HashVerified: false,
            CompatibilityOk: false,
            AuthenticodeSigned: false,
            StagedVersion: null,
            RollbackAvailable: !string.IsNullOrWhiteSpace(rollMarker),
            LastCheckedAt: null,
            LastError: null);
    }

    public AgentUpdateStatusDto GetStatus()
    {
        lock (_gate)
        {
            return _status;
        }
    }

    public async Task<AgentUpdateStatusDto> CheckForUpdatesAsync(
        string? channelOverride = null,
        CancellationToken cancellationToken = default)
    {
        var channel = channelOverride is "beta" or "stable"
            ? channelOverride
            : _options.Value.Cloud.UpdateChannel;

        try
        {
            var (ok, release, errorMessage) = await _cloudClient.GetLatestReleaseAsync(channel, cancellationToken);
            if (!ok)
            {
                return UpdateStatus(channel, null, false, false, false, null, errorMessage ?? "Update check failed.");
            }

            if (release is null)
            {
                return UpdateStatus(channel, null, false, false, true, null, "No published releases on this channel yet.");
            }

            return EvaluateManifest(release);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return UpdateStatus(channel, null, false, false, false, null, $"Cloud update check unavailable: {ex.Message}");
        }
    }

    public AgentUpdateStatusDto EvaluateManifest(AgentUpdateManifestDto manifest)
    {
        ArgumentNullException.ThrowIfNull(manifest);

        var currentSemVer = ParseSemVer(_runtimeState.AgentVersion);
        var targetSemVer = ParseSemVer(manifest.Version);
        if (targetSemVer is null)
        {
            return UpdateStatus(manifest.Channel, manifest, false, false, false, null,
                $"{ApiErrorCodes.ValidationError}: Invalid release SemVer '{manifest.Version}'.");
        }

        // Reject downgrades strictly (anti-rollback-attack protection)
        if (currentSemVer is not null && targetSemVer < currentSemVer)
        {
            return UpdateStatus(manifest.Channel, manifest, false, false, false, null,
                $"{CloudAndUpdateErrorCodes.UpdDowngradeBlocked}: Target {manifest.Version} is older than running {_runtimeState.AgentVersion}.");
        }

        // Enforce HTTPS transport for release download URLs
        if (!Uri.TryCreate(manifest.DownloadUrl, UriKind.Absolute, out var dlUri) ||
            !string.Equals(dlUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            return UpdateStatus(manifest.Channel, manifest, false, false, false, null,
                $"{CloudAndUpdateErrorCodes.UpdInvalidSignature}: Release downloadUrl must use HTTPS.");
        }

        // Check OS compatibility against minOsVersion (e.g. "10.0.19041")
        var minOs = ParseSemVer(manifest.MinOsVersion);
        var hostOs = Environment.OSVersion.Version;
        if (minOs is not null && hostOs < minOs)
        {
            return UpdateStatus(manifest.Channel, manifest, false, false, false, null,
                $"{CloudAndUpdateErrorCodes.UpdIncompatibleOs}: Requires Windows {manifest.MinOsVersion}.");
        }

        // Verify Ed25519 cryptographic signature over canonical manifest fields
        if (!string.Equals(manifest.SignatureAlgorithm, "Ed25519", StringComparison.OrdinalIgnoreCase))
        {
            return UpdateStatus(manifest.Channel, manifest, false, false, false, null,
                $"{CloudAndUpdateErrorCodes.UpdInvalidSignature}: Unsupported signature algorithm '{manifest.SignatureAlgorithm}'.");
        }

        var pubKey = _options.Value.Cloud.ReleaseEd25519PublicKeyBase64;
        if (string.IsNullOrWhiteSpace(pubKey))
        {
            return UpdateStatus(manifest.Channel, manifest, false, false, true, null,
                "Release public key is not configured; manifest signature cannot be verified.");
        }

        var canonical = BuildCanonicalManifestPayload(manifest);
        var sigValid = Ed25519SignatureVerifier.VerifyRawSignature(
            Encoding.UTF8.GetBytes(canonical),
            manifest.SignatureBase64,
            pubKey);

        if (!sigValid)
        {
            _logger.LogWarning("Rejected release manifest {Version} due to invalid Ed25519 signature.", manifest.Version);
            return UpdateStatus(manifest.Channel, manifest, false, false, true, null,
                $"{CloudAndUpdateErrorCodes.UpdInvalidSignature}: Release manifest Ed25519 signature verification failed.");
        }

        var updateAvailable = currentSemVer is not null && targetSemVer > currentSemVer;
        return UpdateStatus(manifest.Channel, manifest, true, false, true, null, null, updateAvailable);
    }

    public async Task<(bool Ok, string? ErrorCode, string? StagedPath, AgentUpdateStatusDto Status)> StageVerifiedPackageAsync(
        AgentUpdateManifestDto manifest,
        byte[] packageBytes,
        CancellationToken cancellationToken = default)
    {
        var evaluated = EvaluateManifest(manifest);
        if (!evaluated.SignatureVerified || !evaluated.CompatibilityOk)
        {
            return (false, CloudAndUpdateErrorCodes.UpdInvalidSignature, null, evaluated);
        }

        var actualHash = Convert.ToHexStringLower(SHA256.HashData(packageBytes));
        var expectedHash = manifest.Sha256Checksum.Trim().ToLowerInvariant();
        if (!ConstantTimeSecurity.FixedTimeEquals(actualHash, expectedHash))
        {
            _logger.LogWarning("Rejected downloaded update package {Version}: SHA-256 mismatch.", manifest.Version);
            var hashFail = UpdateStatus(
                manifest.Channel,
                manifest,
                signatureVerified: true,
                hashVerified: false,
                compatibilityOk: true,
                stagedVersion: null,
                error: $"{CloudAndUpdateErrorCodes.UpdHashMismatch}: Downloaded package SHA-256 checksum mismatch.");
            return (false, CloudAndUpdateErrorCodes.UpdHashMismatch, null, hashFail);
        }

        var updatesDir = Path.Combine(_storagePaths.DataDirectory, "updates", "staging");
        Directory.CreateDirectory(updatesDir);

        // Sanitize filename to prevent path traversal
        var safeFileName = Path.GetFileName(manifest.FileName);
        if (string.IsNullOrWhiteSpace(safeFileName) || safeFileName != manifest.FileName)
        {
            return (false, CloudAndUpdateErrorCodes.UpdInvalidSignature, null,
                UpdateStatus(manifest.Channel, manifest, true, false, true, null, "Unsafe manifest filename."));
        }

        var stagedPath = Path.Combine(updatesDir, safeFileName);
        await File.WriteAllBytesAsync(stagedPath, packageBytes, cancellationToken);

        // Persist rollback point with previous version prior to install handoff
        var rollbackFile = Path.Combine(_storagePaths.DataDirectory, "updates", "rollback.json");
        var markerJson = JsonSerializer.Serialize(new
        {
            previousVersion = _runtimeState.AgentVersion,
            stagedVersion = manifest.Version,
            stagedFile = stagedPath,
            sha256 = actualHash,
            recordedAt = DateTimeOffset.UtcNow.ToString("O")
        }, JsonOptions);
        await File.WriteAllTextAsync(rollbackFile, markerJson, cancellationToken);

        var okStatus = UpdateStatus(
            manifest.Channel,
            manifest,
            signatureVerified: true,
            hashVerified: true,
            compatibilityOk: true,
            stagedVersion: manifest.Version,
            error: null,
            updateAvailableOverride: true,
            rollbackAvailable: true);

        return (true, null, stagedPath, okStatus);
    }

    public static string BuildCanonicalManifestPayload(AgentUpdateManifestDto manifest) =>
        $"{manifest.Version}|{manifest.Channel}|{manifest.FileName}|{manifest.Sha256Checksum.Trim().ToLowerInvariant()}|{manifest.MinOsVersion}";

    private string? LoadRollbackVersion()
    {
        var rollbackFile = Path.Combine(_storagePaths.DataDirectory, "updates", "rollback.json");
        if (!File.Exists(rollbackFile)) return null;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(rollbackFile));
            return doc.RootElement.TryGetProperty("previousVersion", out var prop) ? prop.GetString() : null;
        }
        catch
        {
            return null;
        }
    }

    private AgentUpdateStatusDto UpdateStatus(
        string channel,
        AgentUpdateManifestDto? release,
        bool signatureVerified,
        bool hashVerified,
        bool compatibilityOk,
        string? stagedVersion,
        string? error,
        bool? updateAvailableOverride = null,
        bool? rollbackAvailable = null)
    {
        lock (_gate)
        {
            var next = new AgentUpdateStatusDto(
                CurrentVersion: _runtimeState.AgentVersion,
                Channel: channel,
                UpdateAvailable: updateAvailableOverride ?? (_status.UpdateAvailable && error is null),
                LatestRelease: release,
                SignatureVerified: signatureVerified,
                HashVerified: hashVerified,
                CompatibilityOk: compatibilityOk,
                AuthenticodeSigned: false,
                StagedVersion: stagedVersion,
                RollbackAvailable: rollbackAvailable ?? !string.IsNullOrWhiteSpace(LoadRollbackVersion()),
                LastCheckedAt: DateTimeOffset.UtcNow.ToString("O"),
                LastError: error);
            _status = next;
            return next;
        }
    }

    private static Version? ParseSemVer(string raw)
    {
        var core = raw.Split('-', '+')[0].Trim();
        return Version.TryParse(core, out var v) ? v : null;
    }
}
