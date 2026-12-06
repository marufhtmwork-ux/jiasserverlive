using Jiass.Agent.Contracts;
using Jiass.Agent.Networking;
using Jiass.Agent.Security;
using Jiass.Agent.Services;

namespace Jiass.Agent.Api;

public static class UpdateAndLicenseEndpoints
{
    public static IEndpointRouteBuilder MapPhase7Endpoints(this IEndpointRouteBuilder app)
    {
        var lic = app.MapGroup("/api/agent/license");

        lic.MapGet("/status", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            CloudLicenseService licenseService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var fail))
            {
                return fail;
            }

            return Results.Ok(ApiEnvelope<AgentLicenseStatusDto>.Success(licenseService.GetStatus(), ctx.TraceIdentifier));
        });

        lic.MapPost("/activate", async (
            HttpContext ctx,
            ActivateLicenseKeyRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            CloudLicenseService licenseService,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var fail))
            {
                return fail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body is null || string.IsNullOrWhiteSpace(body.LicenseKey) || !body.Confirmed)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "License key and { confirmed: true } are required.");
            }

            var (ok, errCode, status) = await licenseService.ActivateAsync(body.LicenseKey, cancellationToken);
            if (!ok)
            {
                var httpStatus = errCode == CloudAndUpdateErrorCodes.LicCloudUnavailable
                    ? StatusCodes.Status503ServiceUnavailable
                    : StatusCodes.Status422UnprocessableEntity;
                return Failure(ctx, httpStatus, errCode ?? ApiErrorCodes.ValidationError, status.LastError ?? "Activation failed.");
            }

            return Results.Ok(ApiEnvelope<AgentLicenseStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        lic.MapPost("/sync", async (
            HttpContext ctx,
            SyncLicenseRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            CloudLicenseService licenseService,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var fail))
            {
                return fail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body?.Confirmed != true)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Explicit confirmation ({ confirmed: true }) is required.");
            }

            var (_, _, status) = await licenseService.SyncLeaseAsync(cancellationToken);
            return Results.Ok(ApiEnvelope<AgentLicenseStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        lic.MapPost("/deactivate", async (
            HttpContext ctx,
            DeactivateLicenseRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            CloudLicenseService licenseService,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var fail))
            {
                return fail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body?.Confirmed != true)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Explicit confirmation ({ confirmed: true }) is required.");
            }

            var status = await licenseService.DeactivateAsync(cancellationToken);
            return Results.Ok(ApiEnvelope<AgentLicenseStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        var upd = app.MapGroup("/api/agent/updates");

        upd.MapGet("/status", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            AgentUpdateService updateService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var fail))
            {
                return fail;
            }

            return Results.Ok(ApiEnvelope<AgentUpdateStatusDto>.Success(updateService.GetStatus(), ctx.TraceIdentifier));
        });

        upd.MapPost("/check", async (
            string? channel,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            AgentUpdateService updateService,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var fail))
            {
                return fail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            var status = await updateService.CheckForUpdatesAsync(channel, cancellationToken);
            return Results.Ok(ApiEnvelope<AgentUpdateStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        upd.MapPost("/verify-manifest", (
            HttpContext ctx,
            AgentUpdateManifestDto? manifest,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            AgentUpdateService updateService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var fail))
            {
                return fail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (manifest is null)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Release manifest payload is required.");
            }

            var status = updateService.EvaluateManifest(manifest);
            if (!status.SignatureVerified || !status.CompatibilityOk)
            {
                return Results.Json(
                    ApiEnvelope<AgentUpdateStatusDto>.Failure(
                        CloudAndUpdateErrorCodes.UpdInvalidSignature,
                        status.LastError ?? "Release manifest failed verification.",
                        ctx.TraceIdentifier),
                    statusCode: StatusCodes.Status422UnprocessableEntity);
            }

            return Results.Ok(ApiEnvelope<AgentUpdateStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        return app;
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

        if (requireHost && (!session.CanControlProcesses || !string.Equals(session.ClientType, "host", StringComparison.Ordinal)))
        {
            failure = Failure(
                ctx,
                StatusCodes.Status403Forbidden,
                ApiErrorCodes.AuthForbidden,
                "License and update management actions are restricted to the authenticated Windows Host PC session.");
            return true;
        }

        failure = null!;
        return false;
    }

    private static IResult Failure(HttpContext ctx, int statusCode, string code, string message) =>
        Results.Json(ApiEnvelope<object>.Failure(code, message, ctx.TraceIdentifier), statusCode: statusCode);
}
