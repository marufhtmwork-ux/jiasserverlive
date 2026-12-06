using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Emulators.Optimization;
using Jiass.Agent.Networking;
using Jiass.Agent.Security;

namespace Jiass.Agent.Api;

public static class OptimizationAndBackupEndpoints
{
    public static IEndpointRouteBuilder MapPhase6Endpoints(this IEndpointRouteBuilder app)
    {
        // --- Configuration Read ---
        app.MapGet("/api/agent/emulators/{id}/configuration", async (
            string id,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            IOptimizationEngine engine,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var authFail))
            {
                return authFail;
            }

            if (!EmulatorDetectionHelpers.IsValidEmulatorId(id))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid emulator identifier.");
            }

            var (found, config) = await engine.ReadConfigurationAsync(id, cancellationToken);
            if (!found || config is null)
            {
                return Failure(ctx, StatusCodes.Status404NotFound, ApiErrorCodes.EmuNotFound, $"Emulator '{id}' was not found.");
            }

            return Results.Ok(ApiEnvelope<EmulatorConfigurationDocumentDto>.Success(config, ctx.TraceIdentifier));
        });

        // --- Optimization Profiles, Status, Preview, Apply & Rollback ---
        var opt = app.MapGroup("/api/agent/optimization");

        opt.MapGet("/profiles", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            OptimizationProfileService profiles) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var authFail))
            {
                return authFail;
            }

            return Results.Ok(ApiEnvelope<IReadOnlyList<OptimizationProfileSpecDto>>.Success(
                profiles.GetAdaptedProfiles(),
                ctx.TraceIdentifier));
        });

        opt.MapGet("/status", (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            SystemOptimizationService systemOpt) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var authFail))
            {
                return authFail;
            }

            return Results.Ok(ApiEnvelope<SystemOptimizationStatusDto>.Success(
                systemOpt.GetSystemReadinessStatus(),
                ctx.TraceIdentifier));
        });

        opt.MapGet("/booster", async (
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            EmulatorBoosterService booster,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var authFail))
            {
                return authFail;
            }

            var status = await booster.GetStatusAsync(cancellationToken);
            return Results.Ok(ApiEnvelope<BoosterStatusDto>.Success(status, ctx.TraceIdentifier));
        });

        opt.MapPost("/booster", async (
            HttpContext ctx,
            BoosterToggleRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            EmulatorBoosterService booster,
            CancellationToken cancellationToken) =>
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

            var updated = await booster.SetEnabledAsync(body.Enabled, cancellationToken);
            return Results.Ok(ApiEnvelope<BoosterStatusDto>.Success(updated, ctx.TraceIdentifier));
        });

        opt.MapPost("/preview", async (
            HttpContext ctx,
            OptimizationPreviewRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            IOptimizationEngine engine,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body is null || !EmulatorDetectionHelpers.IsValidEmulatorId(body.EmulatorId))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid optimization preview request.");
            }

            var preview = await engine.PreviewAsync(body, cancellationToken);
            return Results.Ok(ApiEnvelope<OptimizationPreviewDto>.Success(preview, ctx.TraceIdentifier));
        });

        opt.MapPost("/apply", async (
            HttpContext ctx,
            OptimizationApplyRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            IOptimizationEngine engine,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body is null || !EmulatorDetectionHelpers.IsValidEmulatorId(body.EmulatorId))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid optimization apply payload.");
            }

            if (!body.Confirmed)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Explicit confirmation ({ confirmed: true }) is required before modifying configuration.");
            }

            var (statusCode, result) = await engine.ApplyAsync(body, cancellationToken);
            if (statusCode == StatusCodes.Status200OK && result.Success)
            {
                return Results.Ok(ApiEnvelope<OptimizationApplyResultDto>.Success(result, ctx.TraceIdentifier));
            }

            return Results.Json(
                ApiEnvelope<OptimizationApplyResultDto>.Failure(
                    result.ErrorCode ?? ApiErrorCodes.EmuOperationFailed,
                    result.Message,
                    ctx.TraceIdentifier,
                    new Dictionary<string, object?>
                    {
                        ["rolledBack"] = result.RolledBack,
                        ["backupId"] = result.BackupId,
                        ["verified"] = result.Verified
                    }),
                statusCode: statusCode);
        });

        opt.MapPost("/rollback", async (
            HttpContext ctx,
            OptimizationRollbackRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            IOptimizationEngine engine,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body is null || !EmulatorDetectionHelpers.IsValidEmulatorId(body.EmulatorId) || !body.Confirmed)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Explicit confirmation and valid emulatorId are required for rollback.");
            }

            var (statusCode, result) = await engine.RollbackLastAsync(body.EmulatorId, cancellationToken);
            return statusCode == StatusCodes.Status200OK && result.Success
                ? Results.Ok(ApiEnvelope<OptimizationApplyResultDto>.Success(result, ctx.TraceIdentifier))
                : Failure(ctx, statusCode, result.ErrorCode ?? ApiErrorCodes.EmuOperationFailed, result.Message);
        });

        // --- Backups & Restore ---
        var backups = app.MapGroup("/api/agent/backups");

        backups.MapGet("/", (
            string? emulatorId,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            ConfigurationBackupService backupService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: false, out _, out var authFail))
            {
                return authFail;
            }

            if (!string.IsNullOrWhiteSpace(emulatorId) && !EmulatorDetectionHelpers.IsValidEmulatorId(emulatorId))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid emulatorId query parameter.");
            }

            return Results.Ok(ApiEnvelope<IReadOnlyList<ConfigurationBackupDto>>.Success(
                backupService.ListBackups(emulatorId),
                ctx.TraceIdentifier));
        });

        backups.MapPost("/", async (
            HttpContext ctx,
            CreateBackupRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            EmulatorDetectionCacheService cache,
            IOptimizationEngine engine,
            ConfigurationBackupService backupService,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (body is null || !EmulatorDetectionHelpers.IsValidEmulatorId(body.EmulatorId))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid backup creation request.");
            }

            var catalog = await cache.GetCatalogAsync(cancellationToken);
            var emu = catalog.Emulators.FirstOrDefault(e => string.Equals(e.EmulatorId, body.EmulatorId, StringComparison.Ordinal));
            if (emu is null)
            {
                return Failure(ctx, StatusCodes.Status404NotFound, ApiErrorCodes.EmuNotFound, $"Emulator '{body.EmulatorId}' not found.");
            }

            var (found, doc) = await engine.ReadConfigurationAsync(body.EmulatorId, cancellationToken);
            if (!found || doc is null || !doc.IsSupportedVersion || !doc.ConfigFileExists)
            {
                return Failure(ctx, StatusCodes.Status422UnprocessableEntity, OptimizationErrorCodes.OptUnsupportedSetting,
                    doc?.UnsupportedReason ?? "Verified configuration file is unavailable.");
            }

            var instanceId = string.IsNullOrWhiteSpace(body.InstanceId)
                ? doc.Instances.FirstOrDefault()?.InstanceId ?? "Pie64"
                : body.InstanceId;

            var created = await backupService.CreateBackupAsync(emu, instanceId, doc.ConfigFilePath, "manual", body.Notes, cancellationToken);
            return Results.Ok(ApiEnvelope<ConfigurationBackupDto>.Success(created, ctx.TraceIdentifier));
        });

        backups.MapPost("/{backupId}/restore", async (
            string backupId,
            HttpContext ctx,
            RestoreBackupRequestDto? body,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            OptimizationEngine engine,
            CancellationToken cancellationToken) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (!ConfigurationBackupService.IsValidBackupId(backupId))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid backupId format.");
            }

            if (body?.Confirmed != true)
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Explicit confirmation ({ confirmed: true }) is required to restore a backup.");
            }

            var (statusCode, errCode, errMsg, restored) = await engine.RestoreSpecificBackupAsync(backupId, cancellationToken);
            return statusCode == StatusCodes.Status200OK && restored is not null
                ? Results.Ok(ApiEnvelope<ConfigurationBackupDto>.Success(restored, ctx.TraceIdentifier))
                : Failure(ctx, statusCode, errCode ?? ApiErrorCodes.EmuOperationFailed, errMsg ?? "Restore failed.");
        });

        backups.MapDelete("/{backupId}", (
            string backupId,
            HttpContext ctx,
            AgentSessionStore sessions,
            LanNetworkService lanService,
            ConfigurationBackupService backupService) =>
        {
            if (TryRequireSession(ctx, sessions, lanService, requireHost: true, out var session, out var authFail))
            {
                return authFail;
            }

            if (!sessions.ValidateCsrfHeader(ctx, session!))
            {
                return Failure(ctx, StatusCodes.Status403Forbidden, ApiErrorCodes.AuthCsrfBlocked, "Missing or invalid X-CSRF-Token.");
            }

            if (!ConfigurationBackupService.IsValidBackupId(backupId))
            {
                return Failure(ctx, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid backupId format.");
            }

            return backupService.DeleteBackup(backupId)
                ? Results.Ok(ApiEnvelope<object>.Success(new { deleted = true, backupId }, ctx.TraceIdentifier))
                : Failure(ctx, StatusCodes.Status404NotFound, ApiErrorCodes.EmuNotFound, "Backup not found.");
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

        if (requireHost && !session.CanControlProcesses)
        {
            failure = Failure(
                ctx,
                StatusCodes.Status403Forbidden,
                ApiErrorCodes.AuthForbidden,
                "Authenticated device permissions are required for configuration mutations and backup restores.");
            return true;
        }

        failure = null!;
        return false;
    }

    private static IResult Failure(HttpContext ctx, int statusCode, string code, string message) =>
        Results.Json(ApiEnvelope<object>.Failure(code, message, ctx.TraceIdentifier), statusCode: statusCode);
}
