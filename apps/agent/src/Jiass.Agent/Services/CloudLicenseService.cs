using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Security;
using Microsoft.Extensions.Options;
using Microsoft.Win32;

namespace Jiass.Agent.Services;

public sealed record CloudActivateResponse(
    string DeviceId,
    string DeviceSecret,
    string? LicenseLeaseJwt,
    string? LeaseExpiresAt,
    CloudLicenseSummary License);

public sealed record CloudLicenseSummary(
    string Id,
    string MaskedKey,
    string PlanName,
    int MaxDevices,
    string? ExpiresAt,
    string Status);

public sealed record CloudHeartbeatResponse(
    bool LicenseValid,
    string LicenseStatus,
    string? RevokedReason,
    string? LicenseExpiresAt,
    string? LicenseLeaseJwt,
    string? LeaseExpiresAt,
    AgentUpdateManifestDto? LatestRelease);

public interface ICloudApiClient
{
    Task<(bool Ok, CloudActivateResponse? Data, string? ErrorCode, string? ErrorMessage)> ActivateAsync(
        object payload,
        CancellationToken cancellationToken);

    Task<(bool Ok, CloudHeartbeatResponse? Data, string? ErrorCode, string? ErrorMessage)> HeartbeatAsync(
        string deviceId,
        string deviceSecret,
        object payload,
        CancellationToken cancellationToken);

    Task<bool> DeactivateAsync(
        string deviceId,
        string deviceSecret,
        CancellationToken cancellationToken);

    Task<(bool Ok, AgentUpdateManifestDto? Release, string? ErrorMessage)> GetLatestReleaseAsync(
        string channel,
        CancellationToken cancellationToken);
}

public sealed class HttpCloudApiClient : ICloudApiClient
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly HttpClient _http;
    private readonly IOptions<AgentOptions> _options;

    public HttpCloudApiClient(HttpClient http, IOptions<AgentOptions> options)
    {
        _http = http;
        _options = options;
    }

    public async Task<(bool Ok, CloudActivateResponse? Data, string? ErrorCode, string? ErrorMessage)> ActivateAsync(
        object payload,
        CancellationToken cancellationToken)
    {
        return await PostJsonAsync<CloudActivateResponse>("/api/agent/activate", null, null, payload, cancellationToken);
    }

    public async Task<(bool Ok, CloudHeartbeatResponse? Data, string? ErrorCode, string? ErrorMessage)> HeartbeatAsync(
        string deviceId,
        string deviceSecret,
        object payload,
        CancellationToken cancellationToken)
    {
        return await PostJsonAsync<CloudHeartbeatResponse>("/api/agent/heartbeat", deviceId, deviceSecret, payload, cancellationToken);
    }

    public async Task<bool> DeactivateAsync(
        string deviceId,
        string deviceSecret,
        CancellationToken cancellationToken)
    {
        var (ok, _, _, _) = await PostJsonAsync<object>("/api/agent/deactivate", deviceId, deviceSecret, new { }, cancellationToken);
        return ok;
    }

    public async Task<(bool Ok, AgentUpdateManifestDto? Release, string? ErrorMessage)> GetLatestReleaseAsync(
        string channel,
        CancellationToken cancellationToken)
    {
        var baseUrl = _options.Value.Cloud.CloudBaseUrl.TrimEnd('/');
        var ch = channel == "beta" ? "beta" : "stable";
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{baseUrl}/api/releases/latest?channel={ch}");
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

        using var res = await _http.SendAsync(req, cancellationToken);
        var env = await res.Content.ReadFromJsonAsync<ApiEnvelope<LatestReleaseWrapper>>(JsonOptions, cancellationToken);
        if (!res.IsSuccessStatusCode || env is null || !env.Ok)
        {
            return (false, null, env?.Error?.Message ?? $"Cloud returned HTTP {(int)res.StatusCode}.");
        }

        return (true, env.Data?.Release, null);
    }

    private async Task<(bool Ok, T? Data, string? ErrorCode, string? ErrorMessage)> PostJsonAsync<T>(
        string path,
        string? deviceId,
        string? deviceSecret,
        object payload,
        CancellationToken cancellationToken)
    {
        var baseUrl = _options.Value.Cloud.CloudBaseUrl.TrimEnd('/');
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}{path}")
        {
            Content = JsonContent.Create(payload, options: JsonOptions)
        };

        if (!string.IsNullOrWhiteSpace(deviceId) && !string.IsNullOrWhiteSpace(deviceSecret))
        {
            req.Headers.TryAddWithoutValidation("Authorization", $"Agent {deviceId}:{deviceSecret}");
        }

        using var res = await _http.SendAsync(req, cancellationToken);
        var env = await res.Content.ReadFromJsonAsync<ApiEnvelope<T>>(JsonOptions, cancellationToken);
        if (!res.IsSuccessStatusCode || env is null || !env.Ok)
        {
            return (false, default, env?.Error?.Code ?? CloudAndUpdateErrorCodes.LicCloudUnavailable,
                env?.Error?.Message ?? $"Cloud request failed with HTTP {(int)res.StatusCode}.");
        }

        return (true, env.Data, null, null);
    }

    private sealed record LatestReleaseWrapper(AgentUpdateManifestDto? Release);
}

public sealed class CloudLicenseService
{
    private const string SecretKeyName = "cloud-license-state";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly DpapiSecretStore _secretStore;
    private readonly ICloudApiClient _cloudClient;
    private readonly ISystemInfoProvider _systemInfo;
    private readonly AgentRuntimeState _runtimeState;
    private readonly IRegistryReader _registry;
    private readonly IOptions<AgentOptions> _options;
    private readonly ILogger<CloudLicenseService> _logger;
    private readonly object _gate = new();

    public CloudLicenseService(
        DpapiSecretStore secretStore,
        ICloudApiClient cloudClient,
        ISystemInfoProvider systemInfo,
        AgentRuntimeState runtimeState,
        IRegistryReader registry,
        IOptions<AgentOptions> options,
        ILogger<CloudLicenseService> logger)
    {
        _secretStore = secretStore;
        _cloudClient = cloudClient;
        _systemInfo = systemInfo;
        _runtimeState = runtimeState;
        _registry = registry;
        _options = options;
        _logger = logger;
    }

    public AgentLicenseStatusDto GetStatus()
    {
        lock (_gate)
        {
            var stored = ReadStateLocked();
            if (stored is null)
            {
                return new AgentLicenseStatusDto(
                    Status: "unlicensed",
                    MaskedKey: null,
                    PlanName: null,
                    DeviceId: null,
                    ExpiresAt: null,
                    LeaseExpiresAt: null,
                    LeaseVerifiedOffline: false,
                    LastVerifiedAt: null,
                    CloudBaseUrl: _options.Value.Cloud.CloudBaseUrl,
                    LastError: null);
            }

            var leaseVerified = false;
            var effectiveStatus = stored.Status;
            var lastError = stored.LastError;

            if (!string.IsNullOrWhiteSpace(stored.LeaseJwt) &&
                !string.IsNullOrWhiteSpace(_options.Value.Cloud.LeaseEd25519PublicKeyBase64))
            {
                var verify = Ed25519SignatureVerifier.VerifyLicenseLeaseJwt(
                    stored.LeaseJwt,
                    _options.Value.Cloud.LeaseEd25519PublicKeyBase64);
                leaseVerified = verify.IsValid;
                if (!verify.IsValid && !string.IsNullOrWhiteSpace(verify.ErrorReason))
                {
                    lastError = verify.ErrorReason;
                }
            }

            return new AgentLicenseStatusDto(
                Status: effectiveStatus,
                MaskedKey: stored.MaskedKey,
                PlanName: stored.PlanName,
                DeviceId: stored.DeviceId,
                ExpiresAt: stored.ExpiresAt,
                LeaseExpiresAt: stored.LeaseExpiresAt,
                LeaseVerifiedOffline: leaseVerified,
                LastVerifiedAt: stored.LastVerifiedAt,
                CloudBaseUrl: _options.Value.Cloud.CloudBaseUrl,
                LastError: lastError);
        }
    }

    public async Task<(bool Ok, string? ErrorCode, AgentLicenseStatusDto Status)> ActivateAsync(
        string licenseKey,
        CancellationToken cancellationToken = default)
    {
        var sys = _systemInfo.GetSystemInfo();
        var fpHash = ComputeMachineFingerprintHash();

        var payload = new
        {
            licenseKey = licenseKey.Trim().ToUpperInvariant(),
            fingerprintHash = fpHash,
            machineName = Environment.MachineName,
            osVersion = sys.OsVersion,
            agentVersion = _runtimeState.AgentVersion,
            cpuModel = sys.ProcessorName,
            ramTotalMb = (int)Math.Min(int.MaxValue, sys.TotalRamMb),
        };

        try
        {
            var (ok, data, errCode, errMsg) = await _cloudClient.ActivateAsync(payload, cancellationToken);
            if (!ok || data is null)
            {
                _logger.LogWarning("Cloud license activation rejected | ErrorCode={ErrorCode}", errCode);
                return (false, errCode ?? CloudAndUpdateErrorCodes.LicCloudUnavailable,
                    GetStatus() with { LastError = errMsg ?? "Activation rejected by cloud server." });
            }

            var state = new StoredCloudLicenseState(
                DeviceId: data.DeviceId,
                DeviceSecret: data.DeviceSecret,
                MaskedKey: data.License.MaskedKey,
                PlanName: data.License.PlanName,
                Status: data.License.Status,
                ExpiresAt: data.License.ExpiresAt,
                LeaseJwt: data.LicenseLeaseJwt,
                LeaseExpiresAt: data.LeaseExpiresAt,
                LastVerifiedAt: DateTimeOffset.UtcNow.ToString("O"),
                LastError: null);

            lock (_gate)
            {
                SaveStateLocked(state);
            }

            _logger.LogInformation("Device activated with JIASS Cloud | DeviceId={DeviceId} | Status={Status}", data.DeviceId, data.License.Status);
            return (true, null, GetStatus());
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _logger.LogWarning("Cloud license activation unreachable: {Message}", ex.Message);
            return (false, CloudAndUpdateErrorCodes.LicCloudUnavailable,
                GetStatus() with { LastError = "Unable to reach cloud activation server." });
        }
    }

    public async Task<(bool Ok, string? ErrorCode, AgentLicenseStatusDto Status)> SyncLeaseAsync(
        CancellationToken cancellationToken = default)
    {
        StoredCloudLicenseState? current;
        lock (_gate)
        {
            current = ReadStateLocked();
        }

        if (current is null)
        {
            return (false, CloudAndUpdateErrorCodes.LicNotFound, GetStatus());
        }

        try
        {
            var payload = new
            {
                agentVersion = _runtimeState.AgentVersion,
                channel = _options.Value.Cloud.UpdateChannel,
            };

            var (ok, data, errCode, errMsg) = await _cloudClient.HeartbeatAsync(
                current.DeviceId,
                current.DeviceSecret,
                payload,
                cancellationToken);

            if (!ok || data is null)
            {
                var updatedFail = current with { LastError = errMsg ?? "Cloud heartbeat rejected." };
                lock (_gate)
                {
                    SaveStateLocked(updatedFail);
                }
                return (false, errCode ?? CloudAndUpdateErrorCodes.LicCloudUnavailable, GetStatus());
            }

            var updated = current with
            {
                Status = data.LicenseStatus,
                ExpiresAt = data.LicenseExpiresAt,
                LeaseJwt = data.LicenseLeaseJwt ?? current.LeaseJwt,
                LeaseExpiresAt = data.LeaseExpiresAt ?? current.LeaseExpiresAt,
                LastVerifiedAt = DateTimeOffset.UtcNow.ToString("O"),
                LastError = data.LicenseValid ? null : (data.RevokedReason ?? "License is no longer active.")
            };

            lock (_gate)
            {
                SaveStateLocked(updated);
            }

            return (data.LicenseValid, data.LicenseValid ? null : CloudAndUpdateErrorCodes.LicRevoked, GetStatus());
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            // Fall back honestly to offline Ed25519 JWT lease verification.
            var pubKey = _options.Value.Cloud.LeaseEd25519PublicKeyBase64;
            if (!string.IsNullOrWhiteSpace(current.LeaseJwt) && !string.IsNullOrWhiteSpace(pubKey))
            {
                var offlineCheck = Ed25519SignatureVerifier.VerifyLicenseLeaseJwt(current.LeaseJwt, pubKey);
                var updatedOffline = current with
                {
                    LastError = offlineCheck.IsValid
                        ? "Offline mode: using cryptographic Ed25519 license lease."
                        : offlineCheck.ErrorReason
                };
                lock (_gate)
                {
                    SaveStateLocked(updatedOffline);
                }
                return (offlineCheck.IsValid, offlineCheck.IsValid ? null : CloudAndUpdateErrorCodes.LicExpired, GetStatus());
            }

            var offlineFail = current with { LastError = "Cloud unreachable and no verified offline lease available." };
            lock (_gate)
            {
                SaveStateLocked(offlineFail);
            }
            return (false, CloudAndUpdateErrorCodes.LicCloudUnavailable, GetStatus());
        }
    }

    public async Task<AgentLicenseStatusDto> DeactivateAsync(CancellationToken cancellationToken = default)
    {
        StoredCloudLicenseState? current;
        lock (_gate)
        {
            current = ReadStateLocked();
        }

        if (current is not null)
        {
            try
            {
                await _cloudClient.DeactivateAsync(current.DeviceId, current.DeviceSecret, cancellationToken);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                _logger.LogWarning("Cloud deactivate failed offline; clearing local DPAPI device credentials anyway: {Message}", ex.Message);
            }

            lock (_gate)
            {
                _secretStore.DeleteSecret(SecretKeyName);
            }
        }

        return GetStatus();
    }

    private string ComputeMachineFingerprintHash()
    {
        var regResult = _registry.ReadValues(
            RegistryHive.LocalMachine,
            RegistryView.Registry64,
            @"SOFTWARE\Microsoft\Cryptography");

        var machineGuid = regResult.Exists &&
                          regResult.Values.TryGetValue("MachineGuid", out var guidVal) &&
                          !string.IsNullOrWhiteSpace(guidVal)
            ? guidVal
            : Environment.MachineName;

        var raw = $"{Environment.MachineName}|{machineGuid}|{Environment.ProcessorCount}";
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));
    }

    private StoredCloudLicenseState? ReadStateLocked()
    {
        var json = _secretStore.TryReadSecret(SecretKeyName);
        if (string.IsNullOrWhiteSpace(json))
        {
            return null;
        }

        return JsonSerializer.Deserialize<StoredCloudLicenseState>(json, JsonOptions);
    }

    private void SaveStateLocked(StoredCloudLicenseState state)
    {
        var json = JsonSerializer.Serialize(state, JsonOptions);
        _secretStore.SaveSecret(SecretKeyName, json);
    }

    private sealed record StoredCloudLicenseState(
        string DeviceId,
        string DeviceSecret,
        string MaskedKey,
        string PlanName,
        string Status,
        string? ExpiresAt,
        string? LeaseJwt,
        string? LeaseExpiresAt,
        string LastVerifiedAt,
        string? LastError);
}
