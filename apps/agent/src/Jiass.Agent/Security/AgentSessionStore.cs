using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Security;

public sealed class AgentSessionRecord
{
    public required string SessionId { get; init; }
    public required string ClientId { get; init; }
    public required string ClientType { get; init; }
    public required string DeviceLabel { get; init; }
    public required string BrowserSummary { get; init; }
    public required string IpAddress { get; init; }
    public required string TokenHash { get; init; }
    public required string CsrfToken { get; init; }
    public required DateTimeOffset PairedAtUtc { get; init; }
    public required DateTimeOffset ExpiresAtUtc { get; init; }
    public DateTimeOffset LastSeenAtUtc { get; set; }
    public required bool CanManagePairing { get; init; }
    public required bool CanControlProcesses { get; init; }
    public bool Revoked { get; set; }
}

public sealed class AgentSessionStore
{
    public const string SessionCookieName = "jiass_agent_session";
    private const string StoreKeyName = "agent_paired_sessions";

    private readonly DpapiSecretStore _dpapiStore;
    private readonly IOptions<AgentOptions> _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<AgentSessionStore> _logger;
    private readonly Lock _sync = new();
    private readonly Dictionary<string, AgentSessionRecord> _sessionsById = new(StringComparer.Ordinal);

    public event EventHandler<string>? ClientRevoked;

    public AgentSessionStore(
        DpapiSecretStore dpapiStore,
        IOptions<AgentOptions> options,
        ILogger<AgentSessionStore> logger,
        TimeProvider? timeProvider = null)
    {
        _dpapiStore = dpapiStore;
        _options = options;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;
        LoadFromDpapi();
    }

    public (AgentSessionRecord Session, string PlaintextToken) CreateSession(
        string clientType,
        string deviceLabel,
        string browserSummary,
        string ipAddress,
        bool canManagePairing,
        bool canControlProcesses)
    {
        var now = _timeProvider.GetUtcNow();
        var ttl = TimeSpan.FromHours(Math.Clamp(_options.Value.Network.SessionTtlHours, 1, 168));
        var plaintextToken = ConstantTimeSecurity.GenerateRandomToken(32);
        var csrfToken = ConstantTimeSecurity.GenerateRandomToken(24);
        var record = new AgentSessionRecord
        {
            SessionId = $"ses_{ConstantTimeSecurity.GenerateRandomToken(16)}",
            ClientId = $"cli_{ConstantTimeSecurity.GenerateRandomToken(16)}",
            ClientType = clientType,
            DeviceLabel = deviceLabel,
            BrowserSummary = browserSummary,
            IpAddress = ipAddress,
            TokenHash = HashToken(plaintextToken),
            CsrfToken = csrfToken,
            PairedAtUtc = now,
            LastSeenAtUtc = now,
            ExpiresAtUtc = now + ttl,
            CanManagePairing = canManagePairing,
            CanControlProcesses = canControlProcesses,
            Revoked = false
        };

        lock (_sync)
        {
            PruneExpiredLocked(now);
            _sessionsById[record.SessionId] = record;
            PersistLocked();
        }

        _logger.LogInformation(
            "Created authenticated session | ClientId={ClientId} | Type={ClientType} | Label={Label}",
            record.ClientId,
            record.ClientType,
            record.DeviceLabel);

        return (record, plaintextToken);
    }

    public AgentSessionRecord? ResolveFromHttpContext(HttpContext context)
    {
        if (!context.Request.Cookies.TryGetValue(SessionCookieName, out var token) ||
            string.IsNullOrWhiteSpace(token))
        {
            return null;
        }

        return ResolveByToken(token);
    }

    public AgentSessionRecord? ResolveByToken(string? plaintextToken)
    {
        if (string.IsNullOrWhiteSpace(plaintextToken))
        {
            return null;
        }

        var candidateHash = HashToken(plaintextToken);
        var now = _timeProvider.GetUtcNow();

        lock (_sync)
        {
            foreach (var session in _sessionsById.Values)
            {
                if (session.Revoked || session.ExpiresAtUtc <= now)
                {
                    continue;
                }

                if (ConstantTimeSecurity.FixedTimeEquals(session.TokenHash, candidateHash))
                {
                    if ((now - session.LastSeenAtUtc) > TimeSpan.FromSeconds(15))
                    {
                        session.LastSeenAtUtc = now;
                        PersistLocked();
                    }

                    return session;
                }
            }
        }

        return null;
    }

    public bool ValidateCsrfHeader(HttpContext context, AgentSessionRecord session)
    {
        var provided = context.Request.Headers["X-CSRF-Token"].FirstOrDefault();
        return !string.IsNullOrWhiteSpace(provided) &&
               ConstantTimeSecurity.FixedTimeEquals(session.CsrfToken, provided);
    }

    public bool RevokeByClientId(string clientId)
    {
        var revokedAny = false;
        lock (_sync)
        {
            foreach (var session in _sessionsById.Values.Where(s =>
                         !s.Revoked && string.Equals(s.ClientId, clientId, StringComparison.Ordinal)))
            {
                session.Revoked = true;
                revokedAny = true;
            }

            if (revokedAny)
            {
                PersistLocked();
            }
        }

        if (revokedAny)
        {
            _logger.LogInformation("Revoked paired client session | ClientId={ClientId}", clientId);
            ClientRevoked?.Invoke(this, clientId);
        }

        return revokedAny;
    }

    public bool RevokeSession(string sessionId)
    {
        string? clientId = null;
        lock (_sync)
        {
            if (_sessionsById.TryGetValue(sessionId, out var session) && !session.Revoked)
            {
                session.Revoked = true;
                clientId = session.ClientId;
                PersistLocked();
            }
        }

        if (clientId is not null)
        {
            _logger.LogInformation("Session logged out | ClientId={ClientId}", clientId);
            ClientRevoked?.Invoke(this, clientId);
            return true;
        }

        return false;
    }

    public IReadOnlyList<PairedClientSummaryDto> ListActiveClients(string? currentSessionId)
    {
        var now = _timeProvider.GetUtcNow();
        lock (_sync)
        {
            return _sessionsById.Values
                .Where(s => !s.Revoked && s.ExpiresAtUtc > now)
                .OrderByDescending(s => string.Equals(s.SessionId, currentSessionId, StringComparison.Ordinal))
                .ThenByDescending(s => s.LastSeenAtUtc)
                .Select(s => new PairedClientSummaryDto(
                    ClientId: s.ClientId,
                    DeviceLabel: s.DeviceLabel,
                    ClientType: s.ClientType,
                    BrowserSummary: s.BrowserSummary,
                    IpAddress: s.IpAddress,
                    PairedAt: s.PairedAtUtc.ToString("O"),
                    LastSeenAt: s.LastSeenAtUtc.ToString("O"),
                    IsCurrent: string.Equals(s.SessionId, currentSessionId, StringComparison.Ordinal)))
                .ToList();
        }
    }

    public void AppendSessionCookie(HttpContext context, string plaintextToken, DateTimeOffset expiresAt)
    {
        context.Response.Cookies.Append(SessionCookieName, plaintextToken, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Secure = context.Request.IsHttps,
            Path = "/",
            Expires = expiresAt,
            IsEssential = true
        });
    }

    public void ClearSessionCookie(HttpContext context)
    {
        context.Response.Cookies.Delete(SessionCookieName, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Secure = context.Request.IsHttps,
            Path = "/"
        });
    }

    public static string HashToken(string raw) =>
        Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));

    private void PruneExpiredLocked(DateTimeOffset now)
    {
        var staleIds = _sessionsById
            .Where(kv => kv.Value.Revoked || kv.Value.ExpiresAtUtc <= now)
            .Select(kv => kv.Key)
            .ToList();
        foreach (var id in staleIds)
        {
            _sessionsById.Remove(id);
        }
    }

    private void LoadFromDpapi()
    {
        try
        {
            var rawJson = _dpapiStore.TryReadSecret(StoreKeyName);
            if (string.IsNullOrWhiteSpace(rawJson))
            {
                return;
            }

            var records = JsonSerializer.Deserialize<List<AgentSessionRecord>>(rawJson);
            if (records is null)
            {
                return;
            }

            var now = _timeProvider.GetUtcNow();
            lock (_sync)
            {
                foreach (var rec in records.Where(r => !r.Revoked && r.ExpiresAtUtc > now))
                {
                    _sessionsById[rec.SessionId] = rec;
                }
            }
        }
        catch (Exception ex) when (ex is CryptographicException or JsonException or IOException or PlatformNotSupportedException)
        {
            _logger.LogWarning(ex, "Could not load DPAPI paired session store; starting with empty session store.");
        }
    }

    private void PersistLocked()
    {
        try
        {
            var active = _sessionsById.Values.Where(s => !s.Revoked).ToList();
            var json = JsonSerializer.Serialize(active);
            _dpapiStore.SaveSecret(StoreKeyName, json);
        }
        catch (Exception ex) when (ex is IOException or CryptographicException or PlatformNotSupportedException or UnauthorizedAccessException)
        {
            _logger.LogWarning(ex, "Unable to persist paired sessions to DPAPI store.");
        }
    }
}
