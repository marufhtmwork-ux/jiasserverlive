using System.Net;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Networking;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Api;

public static class NetworkAndPairingEndpoints
{
    public static IEndpointRouteBuilder MapPhase5Endpoints(this IEndpointRouteBuilder app)
    {
        // --- Auth & Session ---
        var auth = app.MapGroup("/api/agent/auth");

        auth.MapGet("/session", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService) =>
        {
            var current = sessions.ResolveFromHttpContext(ctx);
            var lanEnabled = lanService.IsLanEnabled;
            if (current is null || (current.ClientType != "host" && !lanEnabled))
            {
                return Results.Ok(ApiEnvelope<AgentSessionDto>.Success(
                    new AgentSessionDto(false, null, null, null, false, false, null, null, lanEnabled),
                    ctx.TraceIdentifier));
            }

            return Results.Ok(ApiEnvelope<AgentSessionDto>.Success(
                new AgentSessionDto(
                    Authenticated: true,
                    ClientId: current.ClientId,
                    ClientType: current.ClientType,
                    DeviceLabel: current.DeviceLabel,
                    CanManagePairing: current.CanManagePairing,
                    CanControlProcesses: current.CanControlProcesses,
                    CsrfToken: current.CsrfToken,
                    ExpiresAt: current.ExpiresAtUtc.ToString("O"),
                    LanEnabled: lanEnabled),
                ctx.TraceIdentifier));
        });

        // Host PC Bootstrap: ONLY allowed from local loopback (127.0.0.1 / ::1)!
        auth.MapPost("/host-session", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService) =>
        {
            var remoteIp = ctx.Connection.RemoteIpAddress;
            var localIp = ctx.Connection.LocalIpAddress;
            if ((remoteIp is not null && !IPAddress.IsLoopback(remoteIp)) ||
                (localIp is not null && !IPAddress.IsLoopback(localIp)))
            {
                return Failure(
                    ctx,
                    StatusCodes.Status403Forbidden,
                    ApiErrorCodes.AuthForbidden,
                    "Host session bootstrap is restricted strictly to loopback (127.0.0.1). Use LAN pairing on remote devices.");
            }

            var existing = sessions.ResolveFromHttpContext(ctx);
            if (existing is not null && existing.ClientType == "host")
            {
                return Results.Ok(ApiEnvelope<AgentSessionDto>.Success(
                    new AgentSessionDto(
                        true,
                        existing.ClientId,
                        existing.ClientType,
                        existing.DeviceLabel,
                        existing.CanManagePairing,
                        existing.CanControlProcesses,
                        existing.CsrfToken,
                        existing.ExpiresAtUtc.ToString("O"),
                        lanService.IsLanEnabled),
                    ctx.TraceIdentifier));
            }

            var ua = TruncateUserAgent(ctx.Request.Headers.UserAgent.FirstOrDefault());
            var (session, plaintextToken) = sessions.CreateSession(
                clientType: "host",
                deviceLabel: "Windows Host PC",
                browserSummary: ua,
                ipAddress: "127.0.0.1",
                canManagePairing: true,
                canControlProcesses: true);

            sessions.AppendSessionCookie(ctx, plaintextToken, session.ExpiresAtUtc);

            return Results.Ok(ApiEnvelope<AgentSessionDto>.Success(
                new AgentSessionDto(
                    true,
                    session.ClientId,
                    session.ClientType,
                    session.DeviceLabel,
                    session.CanManagePairing,
                    session.CanControlProcesses,
                    session.CsrfToken,
                    session.ExpiresAtUtc.ToString("O"),
                    lanService.IsLanEnabled),
                ctx.TraceIdentifier));
        });

        auth.MapPost("/logout", (HttpContext ctx, AgentSessionStore sessions) =>
        {
            var current = sessions.ResolveFromHttpContext(ctx);
            if (current is null)
            {
                return Failure(ctx, StatusCodes.Status401Unauthorized, ApiErrorCodes.AuthUnauthorized, "Authentication required.");
            }

            if (!sessions.ValidateCsrfHeader(ctx, current))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            sessions.RevokeSession(current.SessionId);
            sessions.ClearSessionCookie(ctx);
            return Results.Ok(ApiEnvelope<object>.Success(new { loggedOut = true }, ctx.TraceIdentifier));
        });

        // --- Network Discovery & Explicit LAN Binding ---
        var network = app.MapGroup("/api/agent/network");

        network.MapGet("/addresses", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var authFail))
            {
                return authFail;
            }

            var status = lanService.RefreshInterfaces();
            return Results.Ok(ApiEnvelope<NetworkStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        network.MapPost("/lan", (
            HttpContext ctx,
            LanToggleRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body is null)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Expected JSON body { enabled: boolean }.");
            }

            var (ok, errCode, errMsg, status) = lanService.SetLanEnabled(body.Enabled);
            if (!ok)
            {
                return Failure(ctx, StatusCodes.Status422UnprocessableEntity, errCode ?? Phase5ErrorCodes.NetNoValidInterface, errMsg ?? "Unable to toggle LAN mode.");
            }

            return Results.Ok(ApiEnvelope<NetworkStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        // --- Pairing & Device Management ---
        var pairing = app.MapGroup("/api/agent/pairing");

        pairing.MapPost("/codes", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            PairingManager pairingManager) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            var created = pairingManager.CreateChallenge();
            return Results.Ok(ApiEnvelope<PairingCodeCreatedDto>.Success(created, ctx.TraceIdentifier));
        });

        pairing.MapDelete("/codes/{challengeId}", (
            string challengeId,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            PairingManager pairingManager) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            var canceled = pairingManager.CancelChallenge(challengeId);
            return canceled
                ? Results.Ok(ApiEnvelope<object>.Success(new { canceled = true, challengeId }, ctx.TraceIdentifier))
                : Failure(ctx, StatusCodes.Status404NotFound, Phase5ErrorCodes.PairCodeExpired, "Active pairing code not found.");
        });

        pairing.MapGet("/approvals", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            PairingManager pairingManager) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out _, out var authFail))
            {
                return authFail;
            }

            return Results.Ok(ApiEnvelope<IReadOnlyList<PendingPairingApprovalDto>>.Success(
                pairingManager.ListPendingApprovals(),
                ctx.TraceIdentifier));
        });

        pairing.MapPost("/approvals/{approvalId}/approve", (
            string approvalId,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            PairingManager pairingManager) =>
            HandleApprovalDecision(approvalId, approve: true, ctx, sessions, lanService, pairingManager));

        pairing.MapPost("/approvals/{approvalId}/reject", (
            string approvalId,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            PairingManager pairingManager) =>
            HandleApprovalDecision(approvalId, approve: false, ctx, sessions, lanService, pairingManager));

        pairing.MapPost("/request", (
            HttpContext ctx,
            PairingSubmitRequestDto? body,
            PairingManager pairingManager) =>
        {
            if (body is null)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Expected JSON pairing request body.");
            }

            var remoteIp = NormalizeRemoteIp(ctx.Connection.RemoteIpAddress);
            var ua = TruncateUserAgent(ctx.Request.Headers.UserAgent.FirstOrDefault());

            var (statusCode, errCode, errMsg, approval, claimVerifier) =
                pairingManager.SubmitPairingRequest(body, remoteIp, ua);

            if (statusCode != StatusCodes.Status200OK || approval is null || claimVerifier is null)
            {
                return Failure(ctx, statusCode, errCode ?? Phase5ErrorCodes.PairCodeInvalid, errMsg ?? "Pairing verification failed.");
            }

            ctx.Response.Cookies.Append(PairingManager.PairClaimCookieName, claimVerifier, new CookieOptions
            {
                HttpOnly = true,
                SameSite = SameSiteMode.Lax,
                Secure = ctx.Request.IsHttps,
                Path = "/",
                Expires = approval.ExpiresAtUtc,
                IsEssential = true
            });

            return Results.Ok(ApiEnvelope<PairingRequestOutcomeDto>.Success(
                new PairingRequestOutcomeDto(approval.ApprovalId, approval.Status, approval.ExpiresAtUtc.ToString("O")),
                ctx.TraceIdentifier));
        });

        pairing.MapPost("/complete", async (
            HttpContext ctx,
            AgentSessionStore sessions,
            PairingManager pairingManager) =>
        {
            var approvalId = ctx.Request.Query["approvalId"].FirstOrDefault();
            if (string.IsNullOrWhiteSpace(approvalId) && ctx.Request.ContentLength is > 0)
            {
                try
                {
                    using var doc = await JsonDocument.ParseAsync(ctx.Request.Body, cancellationToken: ctx.RequestAborted);
                    if (doc.RootElement.TryGetProperty("approvalId", out var prop))
                    {
                        approvalId = prop.GetString();
                    }
                }
                catch (JsonException)
                {
                    return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid JSON payload.");
                }
            }

            ctx.Request.Cookies.TryGetValue(PairingManager.PairClaimCookieName, out var claimCookie);
            var remoteIp = NormalizeRemoteIp(ctx.Connection.RemoteIpAddress);

            var (statusCode, errCode, errMsg, outcome, session, plaintextToken) =
                pairingManager.CompletePairing(approvalId ?? string.Empty, claimCookie, remoteIp);

            if (statusCode != StatusCodes.Status200OK || outcome is null)
            {
                return Failure(ctx, statusCode, errCode ?? ApiErrorCodes.AuthForbidden, errMsg ?? "Pairing completion failed.");
            }

            if (outcome.Status == "approved" && session is not null && plaintextToken is not null)
            {
                ctx.Response.Cookies.Delete(PairingManager.PairClaimCookieName, new CookieOptions { Path = "/" });
                sessions.AppendSessionCookie(ctx, plaintextToken, session.ExpiresAtUtc);
            }

            return Results.Ok(ApiEnvelope<PairingRequestOutcomeDto>.Success(outcome, ctx.TraceIdentifier));
        });

        // --- Paired Devices ---
        var devices = app.MapGroup("/api/agent/devices");

        devices.MapGet("/", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out var session, out var authFail))
            {
                return authFail;
            }

            var list = sessions.ListActiveClients(session!.SessionId);
            return Results.Ok(ApiEnvelope<IReadOnlyList<PairedClientSummaryDto>>.Success(list, ctx.TraceIdentifier));
        });

        devices.MapDelete("/{clientId}", (
            string clientId,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (string.Equals(session!.ClientId, clientId, StringComparison.Ordinal))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Cannot revoke the active Host session.");
            }

            var revoked = sessions.RevokeByClientId(clientId);
            return revoked
                ? Results.Ok(ApiEnvelope<object>.Success(new { revoked = true, clientId }, ctx.TraceIdentifier))
                : Failure(ctx, StatusCodes.Status404NotFound, ApiErrorCodes.ValidationError, "Paired device not found.");
        });

        // --- Live Telemetry Snapshot (HTTP Fallback + Initial Frame) ---
        app.MapGet("/api/agent/telemetry/snapshot", async (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            ISystemTelemetrySampler sampler,
            EmulatorDetectionCacheService cache,
            AgentRuntimeState runtimeState,
            IOptions<AgentOptions> optionsAccessor,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var authFail))
            {
                return authFail;
            }

            var net = lanService.GetStatus();
            var opts = optionsAccessor.Value;
            var status = new AgentStatusResponse(
                State: runtimeState.CurrentState,
                ServiceName: AgentConstants.ServiceName,
                DisplayName: AgentConstants.DisplayName,
                ProcessId: runtimeState.ProcessId,
                SessionId: runtimeState.SessionId,
                IsWindowsService: runtimeState.IsWindowsService,
                StartedAt: runtimeState.StartedAt.ToString("O"),
                UptimeSeconds: runtimeState.UptimeSeconds,
                BindAddress: opts.BindAddress,
                Port: opts.Port,
                LanRemoteEnabled: net.LanEnabled,
                PairingEnabled: net.LanEnabled,
                LastHeartbeatAt: runtimeState.LastHeartbeatAt.ToString("O"));

            var system = sampler.Sample();
            var emulators = await cache.GetCatalogAsync(cancellationToken);

            return Results.Ok(ApiEnvelope<TelemetrySnapshotPayloadDto>.Success(
                new TelemetrySnapshotPayloadDto(status, system, emulators, net),
                ctx.TraceIdentifier));
        });

        // --- Authenticated WebSocket Live Monitoring ---
        app.Map("/ws/v1/telemetry", async (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            TelemetryWebSocketManager wsManager,
            IHostApplicationLifetime lifetime) =>
        {
            if (!ctx.WebSockets.IsWebSocketRequest)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "WebSocket upgrade expected at /ws/v1/telemetry.");
            }

            var session = sessions.ResolveFromHttpContext(ctx);
            if (session is null || (session.ClientType != "host" && !lanService.IsLanEnabled))
            {
                return Failure(
                    ctx,
                    StatusCodes.Status401Unauthorized,
                    ApiErrorCodes.AuthUnauthorized,
                    "Authenticated session cookie required for live telemetry WebSocket.");
            }

            await wsManager.HandleConnectionAsync(ctx, session, lifetime.ApplicationStopping);
            return Results.Empty;
        });

        return app;
    }

    private static IResult HandleApprovalDecision(
        string approvalId,
        bool approve,
        HttpContext ctx,
        AgentSessionStore sessions,
        LanNetworkService lanService,
        PairingManager pairingManager)
    {
        if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
        {
            return authFail;
        }

        if (!sessions.ValidateCsrfHeader(ctx, session!))
        {
            return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
        }

        var (found, approval) = pairingManager.DecideApproval(approvalId, approve);
        return found && approval is not null
            ? Results.Ok(ApiEnvelope<object>.Success(new { approvalId, approved = approve, approval }, ctx.TraceIdentifier))
            : Failure(ctx, StatusCodes.Status404NotFound, Phase5ErrorCodes.PairCodeExpired, "Pending pairing approval not found or expired.");
    }

    private static bool TryRequireSession(
        HttpContext ctx,
        AgentSessionStore sessions,
        LanNetworkService lanService,
        bool requireHost,
        out AgentSessionRecord? session,
        out IResult failure)
    {
        session = sessions.ResolveFromHttpContext(ctx);
        if (session is null)
        {
            failure = Failure(ctx, StatusCodes.Status401Unauthorized, ApiErrorCodes.AuthUnauthorized, "Authentication required.");
            return true;
        }

        if (session.ClientType != "host" && !lanService.IsLanEnabled)
        {
            failure = Failure(ctx, StatusCodes.Status403Forbidden, Phase5ErrorCodes.NetLanDisabled, "LAN remote access is currently disabled.");
            return true;
        }

        if (requireHost && !session.CanManagePairing)
        {
            failure = Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthForbidden, "This action requires the authenticated Host PC browser.");
            return true;
        }

        failure = null!;
        return false;
    }

    private static IResult Failure(HttpContext ctx, int statusCode, string code, string message) =>
        Results.Json(ApiEnvelope<object>.Failure(code, message, ctx.TraceIdentifier), statusCode: statusCode);

    private static string NormalizeRemoteIp(IPAddress? ip)
    {
        if (ip is null)
        {
            return "127.0.0.1";
        }

        return ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4().ToString() : ip.ToString();
    }

    private static string TruncateUserAgent(string? ua)
    {
        if (string.IsNullOrWhiteSpace(ua))
        {
            return "Unknown Browser";
        }

        var clean = new string(ua.Trim().Where(c => !char.IsControl(c)).ToArray());
        return clean.Length > 80 ? clean[..80] + "…" : clean;
    }
}
