using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;

namespace Jiass.Agent.Api;

public static class EmulatorEndpoints
{
    public static IEndpointRouteBuilder MapEmulatorEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/agent/emulators");

        group.MapGet("/", async (
            HttpContext httpContext,
            EmulatorDetectionCacheService cache,
            CancellationToken cancellationToken) =>
        {
            if (httpContext.Request.Query.Count > 0)
            {
                return ValidationError(httpContext, "Unexpected query parameters are not permitted.");
            }

            var catalog = await cache.GetCatalogAsync(cancellationToken);
            return Results.Ok(ApiEnvelope<EmulatorCatalogDto>.Success(catalog, httpContext.TraceIdentifier));
        });

        group.MapPost("/refresh", async (
            HttpContext httpContext,
            EmulatorDetectionCacheService cache,
            CancellationToken cancellationToken) =>
        {
            if (httpContext.Request.Query.Count > 0)
            {
                return ValidationError(httpContext, "Unexpected query parameters are not permitted.");
            }

            var (catalog, _) = await cache.RefreshManualAsync(cancellationToken);
            return Results.Ok(ApiEnvelope<EmulatorCatalogDto>.Success(catalog, httpContext.TraceIdentifier));
        });

        group.MapGet("/{id}", async (
            string id,
            HttpContext httpContext,
            EmulatorDetectionCacheService cache,
            CancellationToken cancellationToken) =>
        {
            if (httpContext.Request.Query.Count > 0)
            {
                return ValidationError(httpContext, "Unexpected query parameters are not permitted.");
            }

            if (!EmulatorDetectionHelpers.IsValidEmulatorId(id))
            {
                return ValidationError(httpContext, "Invalid emulator identifier format.");
            }

            var catalog = await cache.GetCatalogAsync(cancellationToken);
            var match = catalog.Emulators.FirstOrDefault(e =>
                string.Equals(e.EmulatorId, id, StringComparison.Ordinal));

            if (match is null)
            {
                return Results.Json(
                    ApiEnvelope<DetectedEmulatorDto>.Failure(
                        ApiErrorCodes.EmuNotFound,
                        $"Emulator '{id}' was not found.",
                        httpContext.TraceIdentifier),
                    statusCode: StatusCodes.Status404NotFound);
            }

            return Results.Ok(ApiEnvelope<DetectedEmulatorDto>.Success(match, httpContext.TraceIdentifier));
        });

        group.MapGet("/{id}/processes", async (
            string id,
            HttpContext httpContext,
            EmulatorDetectionCacheService cache,
            CancellationToken cancellationToken) =>
        {
            if (httpContext.Request.Query.Count > 0)
            {
                return ValidationError(httpContext, "Unexpected query parameters are not permitted.");
            }

            if (!EmulatorDetectionHelpers.IsValidEmulatorId(id))
            {
                return ValidationError(httpContext, "Invalid emulator identifier format.");
            }

            var catalog = await cache.GetCatalogAsync(cancellationToken);
            var match = catalog.Emulators.FirstOrDefault(e =>
                string.Equals(e.EmulatorId, id, StringComparison.Ordinal));

            if (match is null)
            {
                return Results.Json(
                    ApiEnvelope<IReadOnlyList<EmulatorProcessDto>>.Failure(
                        ApiErrorCodes.EmuNotFound,
                        $"Emulator '{id}' was not found.",
                        httpContext.TraceIdentifier),
                    statusCode: StatusCodes.Status404NotFound);
            }

            return Results.Ok(ApiEnvelope<IReadOnlyList<EmulatorProcessDto>>.Success(
                match.Processes,
                httpContext.TraceIdentifier));
        });

        group.MapPost("/{id}/start", (
            string id,
            HttpContext httpContext,
            ILocalRequestAuthorizer authorizer,
            EmulatorProcessManager processManager,
            CancellationToken cancellationToken) =>
            ExecuteProcessOperationAsync(
                id,
                "start",
                requireExplicitConfirmation: false,
                httpContext,
                authorizer,
                () => processManager.StartAsync(id, cancellationToken)));

        group.MapPost("/{id}/shutdown", (
            string id,
            HttpContext httpContext,
            ILocalRequestAuthorizer authorizer,
            EmulatorProcessManager processManager,
            CancellationToken cancellationToken) =>
            ExecuteProcessOperationAsync(
                id,
                "shutdown",
                requireExplicitConfirmation: true,
                httpContext,
                authorizer,
                () => processManager.ShutdownAsync(id, cancellationToken)));

        group.MapPost("/{id}/restart", (
            string id,
            HttpContext httpContext,
            ILocalRequestAuthorizer authorizer,
            EmulatorProcessManager processManager,
            CancellationToken cancellationToken) =>
            ExecuteProcessOperationAsync(
                id,
                "restart",
                requireExplicitConfirmation: true,
                httpContext,
                authorizer,
                () => processManager.RestartAsync(id, cancellationToken)));

        return app;
    }

    private static async Task<IResult> ExecuteProcessOperationAsync(
        string id,
        string operation,
        bool requireExplicitConfirmation,
        HttpContext httpContext,
        ILocalRequestAuthorizer authorizer,
        Func<Task<ProcessManagementCommandOutcome>> executor)
    {
        if (httpContext.Request.Query.Count > 0)
        {
            return ValidationError(httpContext, "Unexpected query parameters are not permitted.");
        }

        if (!EmulatorDetectionHelpers.IsValidEmulatorId(id))
        {
            return ValidationError(httpContext, "Invalid emulator identifier format.");
        }

        var auth = authorizer.AuthorizeProcessOperation(httpContext, id, operation);
        if (!auth.IsAuthorized)
        {
            var details = new Dictionary<string, object?>
            {
                ["operation"] = operation,
                ["emulatorId"] = id
            };

            return Results.Json(
                ApiEnvelope<EmulatorProcessOperationResultDto>.Failure(
                    auth.ErrorCode,
                    auth.Reason,
                    httpContext.TraceIdentifier,
                    details),
                statusCode: auth.StatusCode);
        }

        if (requireExplicitConfirmation)
        {
            ProcessConfirmRequestDto? body = null;
            try
            {
                if (httpContext.Request.ContentLength is > 0 || httpContext.Request.HasJsonContentType())
                {
                    body = await httpContext.Request.ReadFromJsonAsync<ProcessConfirmRequestDto>(
                        httpContext.RequestAborted);
                }
            }
            catch (System.Text.Json.JsonException)
            {
                return ValidationError(httpContext, "Invalid confirmation payload.");
            }

            if (body?.Confirmed != true)
            {
                return ValidationError(
                    httpContext,
                    $"Explicit confirmation ({{ \"confirmed\": true }}) is required for emulator '{operation}'.");
            }
        }

        var outcome = await executor();
        if (outcome.HttpStatusCode == StatusCodes.Status200OK && outcome.ErrorCode is null)
        {
            return Results.Ok(ApiEnvelope<EmulatorProcessOperationResultDto>.Success(
                outcome.Result,
                httpContext.TraceIdentifier));
        }

        var failureDetails = new Dictionary<string, object?>
        {
            ["outcome"] = outcome.Result.Outcome,
            ["affectedProcessIds"] = outcome.Result.AffectedProcessIds
        };

        return Results.Json(
            ApiEnvelope<EmulatorProcessOperationResultDto>.Failure(
                outcome.ErrorCode ?? ApiErrorCodes.EmuOperationFailed,
                outcome.Result.Message,
                httpContext.TraceIdentifier,
                failureDetails),
            statusCode: outcome.HttpStatusCode);
    }

    private static IResult ValidationError(HttpContext httpContext, string message) =>
        Results.Json(
            ApiEnvelope<object>.Failure(
                ApiErrorCodes.ValidationError,
                message,
                httpContext.TraceIdentifier),
            statusCode: StatusCodes.Status400BadRequest);
}
