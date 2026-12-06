using System.Security.Cryptography;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Networking;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Security;

public sealed class PairingChallengeState
{
    public required string ChallengeId { get; init; }
    public required string Salt { get; init; }
    public required string CodeHash { get; init; }
    public required DateTimeOffset CreatedAtUtc { get; init; }
    public required DateTimeOffset ExpiresAtUtc { get; init; }
    public int RemainingAttempts { get; set; }
    public bool Consumed { get; set; }
}

public sealed class PendingApprovalState
{
    public required string ApprovalId { get; init; }
    public required string ClaimVerifierHash { get; init; }
    public required string DeviceLabel { get; init; }
    public required string ClientType { get; init; }
    public required string RemoteIp { get; init; }
    public required string BrowserSummary { get; init; }
    public required DateTimeOffset RequestedAtUtc { get; init; }
    public required DateTimeOffset ExpiresAtUtc { get; init; }
    public string Status { get; set; } = "pending_approval"; // pending_approval | approved | rejected
    public bool Completed { get; set; }
}

public sealed class PairingManager
{
    public const string PairClaimCookieName = "jiass_pair_claim";

    private readonly AgentSessionStore _sessionStore;
    private readonly LanNetworkService _lanService;
    private readonly LocalRateLimiter _rateLimiter;
    private readonly IOptions<AgentOptions> _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<PairingManager> _logger;
    private readonly Lock _sync = new();

    private readonly Dictionary<string, PairingChallengeState> _challenges = new(StringComparer.Ordinal);
    private readonly Dictionary<string, PendingApprovalState> _approvals = new(StringComparer.Ordinal);

    public event EventHandler<PendingPairingApprovalDto>? ApprovalRequested;

    public PairingManager(
        AgentSessionStore sessionStore,
        LanNetworkService lanService,
        LocalRateLimiter rateLimiter,
        IOptions<AgentOptions> options,
        ILogger<PairingManager> logger,
        TimeProvider? timeProvider = null)
    {
        _sessionStore = sessionStore;
        _lanService = lanService;
        _rateLimiter = rateLimiter;
        _options = options;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public PairingCodeCreatedDto CreateChallenge()
    {
        var now = _timeProvider.GetUtcNow();
        var ttl = TimeSpan.FromSeconds(Math.Clamp(_options.Value.Network.PairingCodeTtlSeconds, 30, 600));
        var maxAttempts = Math.Clamp(_options.Value.Network.MaxPairingAttempts, 3, 10);

        var numericCode = RandomNumberGenerator.GetInt32(100_000, 1_000_000).ToString("D6");
        var salt = ConstantTimeSecurity.GenerateRandomToken(16);
        var challengeId = $"pch_{ConstantTimeSecurity.GenerateRandomToken(16)}";

        var state = new PairingChallengeState
        {
            ChallengeId = challengeId,
            Salt = salt,
            CodeHash = AgentSessionStore.HashToken($"{salt}:{numericCode}"),
            CreatedAtUtc = now,
            ExpiresAtUtc = now + ttl,
            RemainingAttempts = maxAttempts,
            Consumed = false
        };

        lock (_sync)
        {
            PruneLocked(now);
            _challenges[challengeId] = state;
        }

        var net = _lanService.GetStatus();
        var primaryLanUrl = net.Interfaces.FirstOrDefault(i => i.IsUsableForLan && i.IsPrimary)?.Url
                            ?? net.Interfaces.FirstOrDefault(i => i.IsUsableForLan)?.Url;

        // QR code carries ONLY the minimal LAN connection target + non-secret challenge identifier.
        // Zero session tokens, license keys, or permanent credentials ever appear in QR payloads.
        var qrTargetBase = primaryLanUrl ?? $"http://127.0.0.1:{net.Port}";
        var qrPayload = $"{qrTargetBase}/?pair={challengeId}";

        _logger.LogInformation(
            "Generated single-use pairing challenge | ChallengeId={ChallengeId} | ExpiresAt={ExpiresAt}",
            challengeId,
            state.ExpiresAtUtc.ToString("O"));

        return new PairingCodeCreatedDto(
            ChallengeId: challengeId,
            PairingCode: numericCode,
            ExpiresAt: state.ExpiresAtUtc.ToString("O"),
            QrPayload: qrPayload,
            RecommendedLanUrl: primaryLanUrl);
    }

    public bool CancelChallenge(string challengeId)
    {
        lock (_sync)
        {
            if (_challenges.TryGetValue(challengeId, out var challenge) && !challenge.Consumed)
            {
                challenge.Consumed = true;
                return true;
            }
        }

        return false;
    }

    public (int StatusCode, string? ErrorCode, string? ErrorMessage, PendingApprovalState? Approval, string? ClaimVerifier)
        SubmitPairingRequest(
            PairingSubmitRequestDto request,
            string remoteIp,
            string browserSummary)
    {
        var netOpts = _options.Value.Network;
        var (allowedRate, retryAfter) = _rateLimiter.TryConsume(
            $"pair-submit:{remoteIp}",
            netOpts.MaxPairingRequestsPerWindow,
            netOpts.RateLimitWindowSeconds);

        if (!allowedRate)
        {
            return (
                StatusCodes.Status429TooManyRequests,
                Phase5ErrorCodes.RateLimited,
                $"Too many pairing attempts. Try again in {retryAfter}s.",
                null,
                null);
        }

        var code = request.PairingCode?.Trim() ?? string.Empty;
        if (code.Length != 6 || !code.All(char.IsAsciiDigit))
        {
            return (
                StatusCodes.Status400BadRequest,
                ApiErrorCodes.ValidationError,
                "Pairing code must be a 6-digit numeric code.",
                null,
                null);
        }

        var clientType = request.ClientType?.Trim().ToLowerInvariant();
        if (clientType is not ("mobile" or "laptop"))
        {
            return (
                StatusCodes.Status400BadRequest,
                ApiErrorCodes.ValidationError,
                "Client type must be 'mobile' or 'laptop'.",
                null,
                null);
        }

        var cleanLabel = SanitizeLabel(request.DeviceLabel);
        if (cleanLabel.Length < 2)
        {
            return (
                StatusCodes.Status400BadRequest,
                ApiErrorCodes.ValidationError,
                "Device label must be at least 2 characters.",
                null,
                null);
        }

        var now = _timeProvider.GetUtcNow();
        PendingApprovalState? createdApproval = null;
        string? claimVerifier = null;

        lock (_sync)
        {
            PruneLocked(now);

            List<PairingChallengeState> candidates;
            if (!string.IsNullOrWhiteSpace(request.ChallengeId))
            {
                if (!_challenges.TryGetValue(request.ChallengeId.Trim(), out var specific))
                {
                    return (
                        StatusCodes.Status404NotFound,
                        Phase5ErrorCodes.PairCodeExpired,
                        "Pairing challenge not found or expired.",
                        null,
                        null);
                }
                candidates = [specific];
            }
            else
            {
                candidates = _challenges.Values
                    .Where(c => !c.Consumed && c.ExpiresAtUtc > now)
                    .ToList();
            }

            if (candidates.Count == 0)
            {
                return (
                    StatusCodes.Status400BadRequest,
                    Phase5ErrorCodes.PairCodeExpired,
                    "No active pairing challenge found. Generate a fresh code on the Host PC.",
                    null,
                    null);
            }

            if (candidates.Any(c => c.Consumed))
            {
                return (
                    StatusCodes.Status410Gone,
                    Phase5ErrorCodes.PairCodeExpired,
                    "This pairing code has already been used or canceled.",
                    null,
                    null);
            }

            if (candidates.All(c => c.ExpiresAtUtc <= now))
            {
                return (
                    StatusCodes.Status410Gone,
                    Phase5ErrorCodes.PairCodeExpired,
                    "This pairing code has expired.",
                    null,
                    null);
            }

            if (candidates.All(c => c.RemainingAttempts <= 0))
            {
                return (
                    StatusCodes.Status429TooManyRequests,
                    Phase5ErrorCodes.PairLockedOut,
                    "Maximum pairing verification attempts reached. Generate a new code on the Host PC.",
                    null,
                    null);
            }

            PairingChallengeState? matched = null;
            foreach (var c in candidates.Where(c => !c.Consumed && c.ExpiresAtUtc > now && c.RemainingAttempts > 0))
            {
                var candidateHash = AgentSessionStore.HashToken($"{c.Salt}:{code}");
                if (ConstantTimeSecurity.FixedTimeEquals(c.CodeHash, candidateHash))
                {
                    matched = c;
                    break;
                }
            }

            if (matched is null)
            {
                var remainingMin = int.MaxValue;
                foreach (var c in candidates.Where(c => !c.Consumed && c.ExpiresAtUtc > now && c.RemainingAttempts > 0))
                {
                    c.RemainingAttempts = Math.Max(0, c.RemainingAttempts - 1);
                    if (c.RemainingAttempts == 0)
                    {
                        c.Consumed = true;
                    }
                    remainingMin = Math.Min(remainingMin, c.RemainingAttempts);
                }

                _logger.LogWarning("Invalid pairing code attempt from {RemoteIp}", remoteIp);

                return remainingMin == 0
                    ? (StatusCodes.Status429TooManyRequests, Phase5ErrorCodes.PairLockedOut,
                        "Too many failed pairing attempts; code locked.", null, null)
                    : (StatusCodes.Status401Unauthorized, Phase5ErrorCodes.PairCodeInvalid,
                        $"Invalid pairing code ({remainingMin} attempts remaining).", null, null);
            }

            // Single-use consumption prevents code replay!
            matched.Consumed = true;

            claimVerifier = ConstantTimeSecurity.GenerateRandomToken(32);
            var approvalTtl = TimeSpan.FromSeconds(Math.Clamp(netOpts.PairingApprovalTtlSeconds, 30, 600));
            createdApproval = new PendingApprovalState
            {
                ApprovalId = $"pap_{ConstantTimeSecurity.GenerateRandomToken(16)}",
                ClaimVerifierHash = AgentSessionStore.HashToken(claimVerifier),
                DeviceLabel = cleanLabel,
                ClientType = clientType,
                RemoteIp = remoteIp,
                BrowserSummary = browserSummary,
                RequestedAtUtc = now,
                ExpiresAtUtc = now + approvalTtl
            };

            _approvals[createdApproval.ApprovalId] = createdApproval;
        }

        var dto = ToDto(createdApproval);
        _logger.LogInformation(
            "Pairing code verified; awaiting explicit Host PC approval | ApprovalId={ApprovalId} | Device={Label} | IP={RemoteIp}",
            dto.ApprovalId,
            dto.DeviceLabel,
            dto.RemoteIp);

        ApprovalRequested?.Invoke(this, dto);
        return (StatusCodes.Status200OK, null, null, createdApproval, claimVerifier);
    }

    public IReadOnlyList<PendingPairingApprovalDto> ListPendingApprovals()
    {
        var now = _timeProvider.GetUtcNow();
        lock (_sync)
        {
            PruneLocked(now);
            return _approvals.Values
                .Where(a => !a.Completed && a.Status == "pending_approval" && a.ExpiresAtUtc > now)
                .OrderByDescending(a => a.RequestedAtUtc)
                .Select(ToDto)
                .ToList();
        }
    }

    public (bool Found, PendingPairingApprovalDto? Approval) DecideApproval(string approvalId, bool approve)
    {
        var now = _timeProvider.GetUtcNow();
        PendingApprovalState? target;
        lock (_sync)
        {
            PruneLocked(now);
            if (!_approvals.TryGetValue(approvalId, out target) ||
                target.Completed ||
                target.ExpiresAtUtc <= now ||
                target.Status != "pending_approval")
            {
                return (false, null);
            }

            target.Status = approve ? "approved" : "rejected";
        }

        _logger.LogInformation(
            "Host PC pairing decision | ApprovalId={ApprovalId} | Approved={Approved} | Device={Label}",
            approvalId,
            approve,
            target.DeviceLabel);

        return (true, ToDto(target));
    }

    public (int StatusCode, string? ErrorCode, string? ErrorMessage, PairingRequestOutcomeDto? Outcome, AgentSessionRecord? Session, string? SessionToken)
        CompletePairing(string approvalId, string? claimVerifierCookie, string remoteIp)
    {
        if (string.IsNullOrWhiteSpace(approvalId) || string.IsNullOrWhiteSpace(claimVerifierCookie))
        {
            return (
                StatusCodes.Status401Unauthorized,
                ApiErrorCodes.AuthUnauthorized,
                "Missing pairing claim credentials.",
                null,
                null,
                null);
        }

        var now = _timeProvider.GetUtcNow();
        var claimHash = AgentSessionStore.HashToken(claimVerifierCookie);
        PendingApprovalState? target;

        lock (_sync)
        {
            PruneLocked(now);
            if (!_approvals.TryGetValue(approvalId, out target) || target.Completed)
            {
                return (
                    StatusCodes.Status404NotFound,
                    Phase5ErrorCodes.PairCodeExpired,
                    "Pairing approval request was not found or already completed.",
                    null,
                    null,
                    null);
            }

            if (!ConstantTimeSecurity.FixedTimeEquals(target.ClaimVerifierHash, claimHash) ||
                !string.Equals(target.RemoteIp, remoteIp, StringComparison.OrdinalIgnoreCase))
            {
                return (
                    StatusCodes.Status403Forbidden,
                    ApiErrorCodes.AuthForbidden,
                    "Pairing claim verifier does not match requesting device.",
                    null,
                    null,
                    null);
            }

            if (target.ExpiresAtUtc <= now)
            {
                target.Completed = true;
                return (
                    StatusCodes.Status410Gone,
                    Phase5ErrorCodes.PairCodeExpired,
                    "Pairing approval expired before completion.",
                    new PairingRequestOutcomeDto(approvalId, "expired", target.ExpiresAtUtc.ToString("O")),
                    null,
                    null);
            }

            if (target.Status == "pending_approval")
            {
                return (
                    StatusCodes.Status200OK,
                    null,
                    null,
                    new PairingRequestOutcomeDto(approvalId, "pending_approval", target.ExpiresAtUtc.ToString("O")),
                    null,
                    null);
            }

            if (target.Status == "rejected")
            {
                target.Completed = true;
                return (
                    StatusCodes.Status403Forbidden,
                    ApiErrorCodes.AuthForbidden,
                    "Pairing request was rejected by the Windows PC user.",
                    new PairingRequestOutcomeDto(approvalId, "rejected", target.ExpiresAtUtc.ToString("O")),
                    null,
                    null);
            }

            // Approved! Consume once atomically to prevent replay / fixation.
            target.Completed = true;
        }

        // Issue fresh rotated session with LAN-scoped permissions (no host pairing control, no Session 0 control).
        var (session, plaintextToken) = _sessionStore.CreateSession(
            clientType: target.ClientType,
            deviceLabel: target.DeviceLabel,
            browserSummary: target.BrowserSummary,
            ipAddress: target.RemoteIp,
            canManagePairing: false,
            canControlProcesses: false);

        return (
            StatusCodes.Status200OK,
            null,
            null,
            new PairingRequestOutcomeDto(approvalId, "approved", target.ExpiresAtUtc.ToString("O")),
            session,
            plaintextToken);
    }

    private void PruneLocked(DateTimeOffset now)
    {
        var expiredChallenges = _challenges
            .Where(kv => kv.Value.ExpiresAtUtc <= now.AddMinutes(-5))
            .Select(kv => kv.Key)
            .ToList();
        foreach (var id in expiredChallenges)
        {
            _challenges.Remove(id);
        }

        var expiredApprovals = _approvals
            .Where(kv => kv.Value.ExpiresAtUtc <= now.AddMinutes(-5))
            .Select(kv => kv.Key)
            .ToList();
        foreach (var id in expiredApprovals)
        {
            _approvals.Remove(id);
        }
    }

    private static string SanitizeLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label))
        {
            return string.Empty;
        }

        var cleaned = new string(label.Trim().Where(c => !char.IsControl(c)).ToArray());
        return cleaned.Length > 48 ? cleaned[..48] : cleaned;
    }

    private static PendingPairingApprovalDto ToDto(PendingApprovalState state) =>
        new(
            ApprovalId: state.ApprovalId,
            DeviceLabel: state.DeviceLabel,
            ClientType: state.ClientType,
            RemoteIp: state.RemoteIp,
            BrowserSummary: state.BrowserSummary,
            RequestedAt: state.RequestedAtUtc.ToString("O"),
            ExpiresAt: state.ExpiresAtUtc.ToString("O"));
}
