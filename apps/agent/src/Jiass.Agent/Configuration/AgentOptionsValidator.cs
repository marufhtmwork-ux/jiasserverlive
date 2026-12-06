using System.Net;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Configuration;

public sealed class AgentOptionsValidator : IValidateOptions<AgentOptions>
{
    public ValidateOptionsResult Validate(string? name, AgentOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        var errors = new List<string>();

        if (string.IsNullOrWhiteSpace(options.BindAddress))
        {
            errors.Add("Agent:BindAddress must not be empty.");
        }
        else if (!IPAddress.TryParse(options.BindAddress.Trim(), out var parsedIp) ||
                 !IPAddress.IsLoopback(parsedIp) ||
                 !string.Equals(parsedIp.ToString(), "127.0.0.1", StringComparison.Ordinal))
        {
            errors.Add(
                $"Agent:BindAddress '{options.BindAddress}' is invalid for Phase 3. Only IPv4 loopback '127.0.0.1' is permitted prior to Phase 5 LAN pairing.");
        }

        if (options.Port is < 1024 or > 65535)
        {
            errors.Add($"Agent:Port '{options.Port}' must be between 1024 and 65535.");
        }

        if (options.HeartbeatIntervalSeconds is < 5 or > 3600)
        {
            errors.Add("Agent:HeartbeatIntervalSeconds must be between 5 and 3600 seconds.");
        }

        if (options.RequestBodyLimitBytes is < 1024 or > 1_048_576)
        {
            errors.Add("Agent:RequestBodyLimitBytes must be between 1024 and 1048576 bytes.");
        }

        if (options.Logging.MaxFileSizeBytes < 1024)
        {
            errors.Add("Agent:Logging:MaxFileSizeBytes must be at least 1024 bytes.");
        }

        if (options.Logging.MaxRetainedFiles is < 1 or > 365)
        {
            errors.Add("Agent:Logging:MaxRetainedFiles must be between 1 and 365.");
        }

        if (options.Emulators.CacheRefreshIntervalSeconds is < 5 or > 3600)
        {
            errors.Add("Agent:Emulators:CacheRefreshIntervalSeconds must be between 5 and 3600.");
        }

        if (options.Emulators.ManualRefreshCooldownSeconds is < 0 or > 300)
        {
            errors.Add("Agent:Emulators:ManualRefreshCooldownSeconds must be between 0 and 300.");
        }

        if (options.Emulators.GracefulShutdownTimeoutSeconds is < 2 or > 60)
        {
            errors.Add("Agent:Emulators:GracefulShutdownTimeoutSeconds must be between 2 and 60.");
        }

        if (options.Network.PairingCodeTtlSeconds is < 30 or > 600)
        {
            errors.Add("Agent:Network:PairingCodeTtlSeconds must be between 30 and 600.");
        }

        if (options.Network.MaxPairingAttempts is < 3 or > 10)
        {
            errors.Add("Agent:Network:MaxPairingAttempts must be between 3 and 10.");
        }

        if (options.Network.SessionTtlHours is < 1 or > 168)
        {
            errors.Add("Agent:Network:SessionTtlHours must be between 1 and 168.");
        }

        if (options.Network.TelemetryPushIntervalMs is < 500 or > 10000)
        {
            errors.Add("Agent:Network:TelemetryPushIntervalMs must be between 500 and 10000.");
        }

        if (options.Network.WebSocketMaxMessageBytes is < 512 or > 65536)
        {
            errors.Add("Agent:Network:WebSocketMaxMessageBytes must be between 512 and 65536.");
        }

        foreach (var origin in options.Security.AdditionalAllowedOrigins ?? [])
        {
            if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) ||
                !IsLoopbackHostName(uri.Host))
            {
                errors.Add(
                    $"Agent:Security:AdditionalAllowedOrigins entry '{origin}' must be a valid loopback HTTP/HTTPS origin in Phase 3.");
            }
        }

        if (!Uri.TryCreate(options.Cloud.CloudBaseUrl, UriKind.Absolute, out var cloudUri) ||
            (cloudUri.Scheme != Uri.UriSchemeHttps &&
             !(cloudUri.Scheme == Uri.UriSchemeHttp && IsLoopbackHostName(cloudUri.Host))))
        {
            errors.Add("Agent:Cloud:CloudBaseUrl must be an HTTPS URL (or loopback HTTP URL for local testing).");
        }

        if (options.Cloud.UpdateChannel is not ("stable" or "beta"))
        {
            errors.Add("Agent:Cloud:UpdateChannel must be 'stable' or 'beta'.");
        }

        if (options.Cloud.HttpTimeoutSeconds is < 3 or > 120)
        {
            errors.Add("Agent:Cloud:HttpTimeoutSeconds must be between 3 and 120.");
        }

        return errors.Count > 0
            ? ValidateOptionsResult.Fail(errors)
            : ValidateOptionsResult.Success;
    }

    private static bool IsLoopbackHostName(string host) =>
        string.Equals(host, "127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(host, "::1", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(host, "[::1]", StringComparison.OrdinalIgnoreCase);
}
