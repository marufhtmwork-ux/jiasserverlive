using System.Runtime.InteropServices;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Logging;
using Jiass.Agent.Networking;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Api;

public static class AgentEndpoints
{
    public static IEndpointRouteBuilder MapAgentEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/agent");

        group.MapGet("/health", (
            HttpContext httpContext,
            AgentRuntimeState runtimeState,
            AgentStoragePaths storagePaths,
            ISecretProtector secretProtector) =>
        {
            if (TryValidateEmptyQuery(httpContext, out var validationError))
            {
                return validationError;
            }

            var rollingLogger = httpContext.RequestServices.GetService<RollingFileLoggerProvider>();
            var dirsOk = storagePaths.TryEnsureDirectories(out _);
            var dpapiOk = secretProtector.IsSupported;
            var loggingOk = rollingLogger?.IsHealthy ?? dirsOk;

            var ready = !runtimeState.IsStopping && dirsOk && dpapiOk;
            var status = runtimeState.IsStopping
                ? "stopping"
                : (ready && loggingOk ? "healthy" : "degraded");

            var data = new AgentHealthResponse(
                Status: status,
                Ready: ready,
                ServiceName: AgentConstants.ServiceName,
                DisplayName: AgentConstants.DisplayName,
                AgentVersion: runtimeState.AgentVersion,
                ProtocolVersion: AgentConstants.ProtocolVersion,
                IsWindowsService: runtimeState.IsWindowsService,
                Checks: new AgentHealthChecks(
                    Kestrel: runtimeState.IsStopping ? "degraded" : "ok",
                    Configuration: "ok",
                    Dpapi: dpapiOk ? "ok" : "unavailable",
                    Logging: loggingOk ? "ok" : "degraded"));

            var envelope = ApiEnvelope<AgentHealthResponse>.Success(data, httpContext.TraceIdentifier);
            return ready
                ? Results.Ok(envelope)
                : Results.Json(envelope, statusCode: StatusCodes.Status503ServiceUnavailable);
        });

        group.MapGet("/status", (
            HttpContext httpContext,
            AgentRuntimeState runtimeState,
            IOptions<AgentOptions> optionsAccessor) =>
        {
            if (TryValidateEmptyQuery(httpContext, out var validationError))
            {
                return validationError;
            }

            var opts = optionsAccessor.Value;
            var lanService = httpContext.RequestServices.GetService<LanNetworkService>();
            var lanEnabled = lanService?.IsLanEnabled ?? false;
            var data = new AgentStatusResponse(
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
                LanRemoteEnabled: lanEnabled,
                PairingEnabled: lanEnabled,
                LastHeartbeatAt: runtimeState.LastHeartbeatAt.ToString("O"));

            return Results.Ok(ApiEnvelope<AgentStatusResponse>.Success(data, httpContext.TraceIdentifier));
        });

        group.MapGet("/version", (
            HttpContext httpContext,
            AgentRuntimeState runtimeState) =>
        {
            if (TryValidateEmptyQuery(httpContext, out var validationError))
            {
                return validationError;
            }

            var data = new AgentVersionResponse(
                ServiceName: AgentConstants.ServiceName,
                DisplayName: AgentConstants.DisplayName,
                AgentVersion: runtimeState.AgentVersion,
                ProtocolVersion: AgentConstants.ProtocolVersion,
                MinSupportedProtocolVersion: AgentConstants.MinSupportedProtocolVersion,
                TargetFramework: "net10.0-windows",
                RuntimeVersion: RuntimeInformation.FrameworkDescription.Trim(),
                OsPlatform: OperatingSystem.IsWindows() ? "Windows" : RuntimeInformation.OSDescription);

            return Results.Ok(ApiEnvelope<AgentVersionResponse>.Success(data, httpContext.TraceIdentifier));
        });

        group.MapGet("/system/info", (
            HttpContext httpContext,
            ISystemInfoProvider systemInfoProvider) =>
        {
            if (TryValidateEmptyQuery(httpContext, out var validationError))
            {
                return validationError;
            }

            var info = systemInfoProvider.GetSystemInfo();
            return Results.Ok(ApiEnvelope<AgentSystemInfoResponse>.Success(info, httpContext.TraceIdentifier));
        });

        return app;
    }

    private static bool TryValidateEmptyQuery(HttpContext context, out IResult result)
    {
        if (context.Request.Query.Count == 0)
        {
            result = null!;
            return false;
        }

        var invalidKeys = context.Request.Query.Keys.ToArray();
        var details = new Dictionary<string, object?> { ["unexpectedQueryParameters"] = invalidKeys };
        var envelope = ApiEnvelope<object>.Failure(
            ApiErrorCodes.ValidationError,
            "Unexpected query parameters are not permitted on this endpoint.",
            context.TraceIdentifier,
            details);

        result = Results.Json(envelope, statusCode: StatusCodes.Status400BadRequest);
        return true;
    }
}
