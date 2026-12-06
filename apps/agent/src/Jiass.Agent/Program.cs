using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Jiass.Agent.Api;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Configuration;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Emulators.Optimization;
using Jiass.Agent.Logging;
using Jiass.Agent.Networking;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting.WindowsServices;
using Microsoft.Extensions.Options;

if (args.Length >= 2 && string.Equals(args[0], "--close-window", StringComparison.Ordinal))
{
    return InteractiveSessionHelper.RunCloseWindowHelper(args);
}

var contentRoot = WindowsServiceHelpers.IsWindowsService()
    ? AppContext.BaseDirectory
    : Directory.GetCurrentDirectory();
var initialWwwRoot = Path.Combine(contentRoot, "wwwroot");

var webOptions = new WebApplicationOptions
{
    Args = args,
    ContentRootPath = contentRoot,
    WebRootPath = Directory.Exists(initialWwwRoot) ? initialWwwRoot : null
};

var builder = WebApplication.CreateBuilder(webOptions);

builder.Host.UseWindowsService(options =>
{
    options.ServiceName = AgentConstants.ServiceName;
});

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    options.SerializerOptions.DictionaryKeyPolicy = JsonNamingPolicy.CamelCase;
});

builder.Services.AddSingleton<IValidateOptions<AgentOptions>, AgentOptionsValidator>();
builder.Services
    .AddOptions<AgentOptions>()
    .BindConfiguration(AgentOptions.SectionName)
    .ValidateOnStart();

var initialAgentOptions = builder.Configuration
    .GetSection(AgentOptions.SectionName)
    .Get<AgentOptions>() ?? new AgentOptions();

var storagePaths = AgentStoragePaths.Resolve(initialAgentOptions);
storagePaths.TryEnsureDirectories(out _);

builder.Services.AddSingleton(storagePaths);

var dynamicKestrelConfig = new DynamicKestrelConfigProvider();
dynamicKestrelConfig.UpdateBoundUrls([AgentConstants.LoopbackBindAddress], initialAgentOptions.Port);
var kestrelConfigRoot = new ConfigurationBuilder()
    .Add(dynamicKestrelConfig)
    .Build();

builder.Services.AddSingleton(dynamicKestrelConfig);

RollingFileLoggerProvider? rollingFileProvider = null;
if (initialAgentOptions.Logging.Enabled)
{
    var rollingOptions = new RollingFileLoggerOptions
    {
        Directory = storagePaths.LogDirectory,
        MaxFileSizeBytes = Math.Max(1024, initialAgentOptions.Logging.MaxFileSizeBytes),
        MaxRetainedFiles = Math.Clamp(initialAgentOptions.Logging.MaxRetainedFiles, 1, 365),
        MinimumLevel = initialAgentOptions.Logging.MinimumLevel
    };

    rollingFileProvider = new RollingFileLoggerProvider(rollingOptions);
    builder.Logging.AddProvider(rollingFileProvider);
    builder.Services.AddSingleton(rollingFileProvider);
}

if (builder.Environment.IsDevelopment())
{
    builder.Logging.SetMinimumLevel(LogLevel.Debug);
}
else
{
    builder.Logging.SetMinimumLevel(LogLevel.Information);
}

builder.WebHost.ConfigureKestrel((context, serverOptions) =>
{
    var opts = context.Configuration.GetSection(AgentOptions.SectionName).Get<AgentOptions>()
               ?? new AgentOptions();

    serverOptions.AddServerHeader = false;
    serverOptions.Limits.MaxRequestBodySize = Math.Clamp(opts.RequestBodyLimitBytes, 1024, 1_048_576);
    serverOptions.Limits.MaxRequestHeadersTotalSize = 16_384;
    serverOptions.Limits.MaxRequestLineSize = 4_096;

    // Binds strictly 127.0.0.1 by default and dynamically adds/removes validated
    // private IPv4 interfaces only when explicit LAN mode is enabled (never 0.0.0.0).
    serverOptions.Configure(kestrelConfigRoot, reloadOnChange: true);
});

var dpapiScope = WindowsServiceHelpers.IsWindowsService()
    ? DataProtectionScope.LocalMachine
    : DataProtectionScope.CurrentUser;

builder.Services.AddSingleton<ISecretProtector>(_ => new DpapiSecretProtector(dpapiScope));
builder.Services.AddSingleton<DpapiSecretStore>();
builder.Services.AddSingleton<LocalRateLimiter>();
builder.Services.AddSingleton<AgentRuntimeState>();
builder.Services.AddSingleton<ISystemInfoProvider, WindowsSystemInfoProvider>();
builder.Services.AddSingleton<ISystemTelemetrySampler, WindowsSystemTelemetrySampler>();

// Networking, Pairing & Authenticated Sessions (Phase 5)
builder.Services.AddSingleton<INetworkInterfaceProvider, WindowsNetworkInterfaceProvider>();
builder.Services.AddSingleton<LanNetworkService>();
builder.Services.AddSingleton<AgentSessionStore>();
builder.Services.AddSingleton<PairingManager>();
builder.Services.AddSingleton<TelemetryWebSocketManager>();

// Emulator Detection & Process Safety (Phase 4 + Phase 5 Auth)
builder.Services.AddSingleton<IRegistryReader, WindowsRegistryReader>();
builder.Services.AddSingleton<IFileSystemReader, WindowsFileSystemReader>();
builder.Services.AddSingleton<IExecutableMetadataReader, WindowsExecutableMetadataReader>();
builder.Services.AddSingleton<IProcessInspector, WindowsProcessInspector>();
builder.Services.AddSingleton<IProcessController, WindowsProcessController>();
builder.Services.AddSingleton<IBoosterProcessTuner, WindowsBoosterProcessTuner>();
builder.Services.AddSingleton<IFileContentStore, WindowsFileContentStore>();
builder.Services.AddSingleton<IEmulatorDetectionAdapter, BlueStacksDetectionAdapter>();
builder.Services.AddSingleton<IEmulatorDetectionAdapter, MsiAppPlayerDetectionAdapter>();
builder.Services.AddSingleton<EmulatorDetectionEngine>();
builder.Services.AddSingleton<EmulatorDetectionCacheService>();
builder.Services.AddSingleton<EmulatorBoosterService>();
builder.Services.AddSingleton<ILocalRequestAuthorizer, Phase5SessionProcessAuthorizer>();
builder.Services.AddSingleton<EmulatorProcessManager>();

// Optimization Engine, Profiles, Config Adapters & Backups (Phase 6)
builder.Services.AddSingleton<IEmulatorConfigurationAdapter, BlueStacksConfigurationAdapter>();
builder.Services.AddSingleton<IEmulatorConfigurationAdapter, MsiAppPlayerConfigurationAdapter>();
builder.Services.AddSingleton<OptimizationProfileService>();
builder.Services.AddSingleton<OptimizationValidationService>();
builder.Services.AddSingleton<ConfigurationBackupService>();
builder.Services.AddSingleton<OptimizationHistoryService>();
builder.Services.AddSingleton<SystemOptimizationService>();
builder.Services.AddSingleton<OptimizationEngine>();
builder.Services.AddSingleton<IOptimizationEngine>(sp => sp.GetRequiredService<OptimizationEngine>());

// Cloud License Sync & Signed Update Verification (Phase 7)
builder.Services.AddHttpClient<ICloudApiClient, HttpCloudApiClient>((sp, client) =>
{
    var opts = sp.GetRequiredService<IOptions<AgentOptions>>().Value;
    client.Timeout = TimeSpan.FromSeconds(Math.Clamp(opts.Cloud.HttpTimeoutSeconds, 3, 120));
});
builder.Services.AddSingleton<CloudLicenseService>();
builder.Services.AddSingleton<AgentUpdateService>();

builder.Services.AddHostedService<AgentLifecycleWorker>();
builder.Services.AddHostedService<TelemetryBroadcastWorker>();

var app = builder.Build();

// Ensure LanNetworkService initializes persisted preferences + Kestrel bindings at startup.
_ = app.Services.GetRequiredService<LanNetworkService>();

app.UseMiddleware<ApiExceptionHandlingMiddleware>();
app.UseMiddleware<LocalSecurityMiddleware>();

app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(15)
});

var wwwrootPath = Path.Combine(app.Environment.ContentRootPath, "wwwroot");
if (Directory.Exists(wwwrootPath))
{
    var wwwrootProvider = new PhysicalFileProvider(wwwrootPath);
    app.Use(async (context, next) =>
    {
        if (!context.Request.Path.StartsWithSegments("/api") &&
            !context.Request.Path.StartsWithSegments("/ws"))
        {
            context.Response.Headers["Content-Security-Policy"] =
                "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'";
        }
        await next();
    });
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = wwwrootProvider });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = wwwrootProvider });
}

app.UseStatusCodePages(async statusCodeContext =>
{
    var httpContext = statusCodeContext.HttpContext;
    if (httpContext.Response.HasStarted)
    {
        return;
    }

    var status = httpContext.Response.StatusCode;
    var (code, message) = status switch
    {
        StatusCodes.Status404NotFound => (
            ApiErrorCodes.ValidationError,
            "The requested Agent endpoint was not found."),
        StatusCodes.Status405MethodNotAllowed => (
            ApiErrorCodes.ValidationError,
            $"HTTP method '{httpContext.Request.Method}' is not supported for this endpoint."),
        _ => (
            ApiErrorCodes.ValidationError,
            $"Request failed with status code {status}.")
    };

    httpContext.Response.ContentType = "application/json; charset=utf-8";
    var envelope = ApiEnvelope<object>.Failure(code, message, httpContext.TraceIdentifier);
    await httpContext.Response.WriteAsJsonAsync(
        envelope,
        new JsonSerializerOptions(JsonSerializerDefaults.Web));
});

app.MapAgentEndpoints();
app.MapEmulatorEndpoints();
app.MapPhase5Endpoints();
app.MapPhase6Endpoints();
app.MapPhase7Endpoints();

if (Directory.Exists(wwwrootPath))
{
    app.MapFallbackToFile("{*path:regex(^(?!(?:api|ws|assets)(?:/|$))[^.]*$)}", "index.html");
}

app.Run();
return 0;

public partial class Program;
