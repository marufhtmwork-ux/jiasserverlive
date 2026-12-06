using System.Net;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;

namespace Jiass.Agent.Security;

public sealed record SecurityValidationResult(
    bool IsAllowed,
    int StatusCode = 200,
    string? ErrorCode = null,
    string? Message = null);

public static class RequestSecurityPolicy
{
    public static SecurityValidationResult ValidateRequest(
        IPAddress? remoteIp,
        string? hostHeader,
        string? originHeader,
        string? secFetchSite,
        AgentOptions options,
        IPAddress? localIp = null,
        IReadOnlyList<string>? activeAllowedHosts = null,
        bool? lanEnabledOverride = null,
        Func<IPAddress?, IPAddress?, bool>? incomingConnectionGuard = null)
    {
        ArgumentNullException.ThrowIfNull(options);

        var lanEnabled = lanEnabledOverride ?? options.Network.LanEnabled;

        if (incomingConnectionGuard is not null)
        {
            if (!incomingConnectionGuard(localIp, remoteIp))
            {
                return new SecurityValidationResult(
                    IsAllowed: false,
                    StatusCode: StatusCodes.Status403Forbidden,
                    ErrorCode: ApiErrorCodes.AuthForbidden,
                    Message: lanEnabled
                        ? "Connections from public or unbound network interfaces are rejected."
                        : "Non-loopback connections are rejected while LAN mode is disabled.");
            }
        }
        else if (remoteIp is not null && !IPAddress.IsLoopback(remoteIp))
        {
            return new SecurityValidationResult(
                IsAllowed: false,
                StatusCode: StatusCodes.Status403Forbidden,
                ErrorCode: ApiErrorCodes.AuthForbidden,
                Message: "Non-loopback connections are rejected in loopback-only mode.");
        }

        var allowedHosts = activeAllowedHosts ?? ["127.0.0.1", "localhost", "::1", "[::1]"];

        if (options.Security.ValidateHostHeader)
        {
            if (!IsAllowedHostHeader(hostHeader, options.Port, options.Security.AllowPortlessLocalhostInTests, allowedHosts))
            {
                return new SecurityValidationResult(
                    IsAllowed: false,
                    StatusCode: StatusCodes.Status403Forbidden,
                    ErrorCode: ApiErrorCodes.AuthInvalidHost,
                    Message: "Host header is missing or not an allowed local/LAN host.");
            }
        }

        if (options.Security.ValidateOriginHeader)
        {
            if (string.Equals(secFetchSite, "cross-site", StringComparison.OrdinalIgnoreCase))
            {
                return new SecurityValidationResult(
                    IsAllowed: false,
                    StatusCode: StatusCodes.Status403Forbidden,
                    ErrorCode: ApiErrorCodes.AuthCsrfBlocked,
                    Message: "Cross-site requests are rejected.");
            }

            if (originHeader is not null &&
                !IsAllowedOriginHeader(
                    originHeader,
                    options.Port,
                    options.Security.AdditionalAllowedOrigins,
                    options.Security.AllowPortlessLocalhostInTests,
                    allowedHosts))
            {
                return new SecurityValidationResult(
                    IsAllowed: false,
                    StatusCode: StatusCodes.Status403Forbidden,
                    ErrorCode: ApiErrorCodes.AuthCsrfBlocked,
                    Message: "Origin header is not an allowed local/LAN origin.");
            }
        }

        return new SecurityValidationResult(IsAllowed: true);
    }

    public static bool IsAllowedHostHeader(
        string? hostHeader,
        int expectedPort,
        bool allowPortlessLocalhost,
        IReadOnlyList<string>? allowedHosts = null)
    {
        if (string.IsNullOrWhiteSpace(hostHeader))
        {
            return false;
        }

        HostString parsed;
        try
        {
            parsed = HostString.FromUriComponent(hostHeader.Trim());
        }
        catch (FormatException)
        {
            return false;
        }

        var list = allowedHosts ?? ["127.0.0.1", "localhost", "::1", "[::1]"];
        if (!parsed.HasValue || !list.Contains(parsed.Host, StringComparer.OrdinalIgnoreCase))
        {
            return false;
        }

        if (parsed.Port.HasValue)
        {
            return parsed.Port.Value == expectedPort;
        }

        return allowPortlessLocalhost;
    }

    public static bool IsAllowedOriginHeader(
        string originHeader,
        int expectedPort,
        IReadOnlyCollection<string>? additionalAllowedOrigins,
        bool allowPortlessLocalhost,
        IReadOnlyList<string>? allowedHosts = null)
    {
        if (string.IsNullOrWhiteSpace(originHeader) ||
            string.Equals(originHeader.Trim(), "null", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var trimmed = originHeader.Trim();

        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri))
        {
            return false;
        }

        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
        {
            return false;
        }

        if (additionalAllowedOrigins is not null)
        {
            foreach (var extra in additionalAllowedOrigins)
            {
                if (string.Equals(extra.TrimEnd('/'), trimmed.TrimEnd('/'), StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
        }

        var list = allowedHosts ?? ["127.0.0.1", "localhost", "::1", "[::1]"];
        if (!list.Contains(uri.Host, StringComparer.OrdinalIgnoreCase))
        {
            return false;
        }

        if (!uri.IsDefaultPort)
        {
            return uri.Port == expectedPort;
        }

        return allowPortlessLocalhost;
    }

    /// <summary>
    /// CSRF guard helper for future state-changing endpoints (POST/PUT/PATCH/DELETE).
    /// Enforces Origin/Sec-Fetch-Site validation plus constant-time X-CSRF-Token verification.
    /// </summary>
    public static SecurityValidationResult ValidateStateChangingCsrf(
        string httpMethod,
        string? expectedCsrfToken,
        string? providedCsrfToken,
        string? originHeader,
        string? secFetchSite,
        AgentOptions options)
    {
        if (HttpMethods.IsGet(httpMethod) || HttpMethods.IsHead(httpMethod) || HttpMethods.IsOptions(httpMethod))
        {
            return new SecurityValidationResult(IsAllowed: true);
        }

        if (string.Equals(secFetchSite, "cross-site", StringComparison.OrdinalIgnoreCase))
        {
            return new SecurityValidationResult(
                false,
                StatusCodes.Status403Forbidden,
                ApiErrorCodes.AuthCsrfBlocked,
                "Cross-site mutation rejected.");
        }

        if (!string.IsNullOrWhiteSpace(originHeader) &&
            !IsAllowedOriginHeader(
                originHeader,
                options.Port,
                options.Security.AdditionalAllowedOrigins,
                options.Security.AllowPortlessLocalhostInTests))
        {
            return new SecurityValidationResult(
                false,
                StatusCodes.Status403Forbidden,
                ApiErrorCodes.AuthCsrfBlocked,
                "Origin header rejected for state-changing request.");
        }

        if (string.IsNullOrEmpty(expectedCsrfToken) ||
            !ConstantTimeSecurity.FixedTimeEquals(expectedCsrfToken, providedCsrfToken))
        {
            return new SecurityValidationResult(
                false,
                StatusCodes.Status403Forbidden,
                ApiErrorCodes.AuthCsrfBlocked,
                "Missing or invalid CSRF token.");
        }

        return new SecurityValidationResult(IsAllowed: true);
    }

    public static bool IsLoopbackHostName(string host) =>
        string.Equals(host, "127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(host, "::1", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(host, "[::1]", StringComparison.OrdinalIgnoreCase);
}
