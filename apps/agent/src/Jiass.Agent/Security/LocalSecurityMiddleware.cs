using System.Diagnostics;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Networking;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Security;

public sealed class LocalSecurityMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<LocalSecurityMiddleware> _logger;

    public LocalSecurityMiddleware(RequestDelegate next, ILogger<LocalSecurityMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context, IOptions<AgentOptions> optionsAccessor)
    {
        var requestId = context.TraceIdentifier;
        context.Response.Headers["X-Request-Id"] = requestId;
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        context.Response.Headers["X-Frame-Options"] = "DENY";
        context.Response.Headers["Cache-Control"] = "no-store";
        context.Response.Headers["Referrer-Policy"] = "no-referrer";

        var options = optionsAccessor.Value;

        if (context.Request.ContentLength.HasValue &&
            context.Request.ContentLength.Value > options.RequestBodyLimitBytes)
        {
            await WriteErrorAsync(
                context,
                StatusCodes.Status413PayloadTooLarge,
                ApiErrorCodes.ValidationError,
                "Request payload exceeds maximum allowed size.",
                requestId);
            return;
        }

        var lanService = context.RequestServices.GetService<LanNetworkService>();
        var validation = RequestSecurityPolicy.ValidateRequest(
            context.Connection.RemoteIpAddress,
            context.Request.Headers.Host.FirstOrDefault(),
            context.Request.Headers.Origin.FirstOrDefault(),
            context.Request.Headers["Sec-Fetch-Site"].FirstOrDefault(),
            options,
            context.Connection.LocalIpAddress,
            lanService?.GetActiveAllowedHosts(),
            lanService?.IsLanEnabled,
            lanService is null ? null : lanService.IsIncomingConnectionAllowed);

        if (!validation.IsAllowed)
        {
            _logger.LogWarning(
                "Blocked request {Method} {Path} with code {ErrorCode} from {RemoteIp}",
                context.Request.Method,
                context.Request.Path.Value,
                validation.ErrorCode,
                context.Connection.RemoteIpAddress?.ToString() ?? "in-memory");

            await WriteErrorAsync(
                context,
                validation.StatusCode,
                validation.ErrorCode ?? ApiErrorCodes.AuthForbidden,
                validation.Message ?? "Request rejected by local security policy.",
                requestId);
            return;
        }

        await _next(context);
    }

    private static Task WriteErrorAsync(
        HttpContext context,
        int statusCode,
        string code,
        string message,
        string requestId)
    {
        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/json; charset=utf-8";
        var payload = ApiEnvelope<object>.Failure(code, message, requestId);
        return context.Response.WriteAsJsonAsync(payload, new JsonSerializerOptions(JsonSerializerDefaults.Web));
    }
}

public sealed class ApiExceptionHandlingMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ApiExceptionHandlingMiddleware> _logger;

    public ApiExceptionHandlingMiddleware(
        RequestDelegate next,
        ILogger<ApiExceptionHandlingMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        var requestId = context.TraceIdentifier;
        try
        {
            await _next(context);
        }
        catch (BadHttpRequestException ex)
        {
            _logger.LogWarning(
                "Malformed HTTP request for {Method} {Path}: {StatusCode}",
                context.Request.Method,
                context.Request.Path.Value,
                ex.StatusCode);

            if (!context.Response.HasStarted)
            {
                var status = ex.StatusCode >= 400 && ex.StatusCode < 500
                    ? ex.StatusCode
                    : StatusCodes.Status400BadRequest;

                context.Response.Clear();
                context.Response.StatusCode = status;
                var envelope = ApiEnvelope<object>.Failure(
                    ApiErrorCodes.ValidationError,
                    status == StatusCodes.Status413PayloadTooLarge
                        ? "Request payload exceeds maximum allowed size."
                        : "Malformed HTTP request.",
                    requestId);
                await context.Response.WriteAsJsonAsync(
                    envelope,
                    new JsonSerializerOptions(JsonSerializerDefaults.Web));
            }
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            // Client aborted request; no response body needed.
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Unhandled exception processing {Method} {Path} (RequestId: {RequestId})",
                context.Request.Method,
                context.Request.Path.Value,
                requestId);

            if (!context.Response.HasStarted)
            {
                context.Response.Clear();
                context.Response.StatusCode = StatusCodes.Status500InternalServerError;
                var envelope = ApiEnvelope<object>.Failure(
                    ApiErrorCodes.InternalError,
                    "An unexpected internal error occurred.",
                    requestId);
                await context.Response.WriteAsJsonAsync(
                    envelope,
                    new JsonSerializerOptions(JsonSerializerDefaults.Web));
            }
        }
    }
}
