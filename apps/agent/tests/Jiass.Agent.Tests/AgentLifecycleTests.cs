using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json;
using Jiass.Agent.Api;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class AgentLifecycleTests
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task AgentLifecycleWorker_StartsAndStopsGracefully()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-worker-" + Guid.NewGuid().ToString("N"));
        try
        {
            var opts = new AgentOptions
            {
                DataDirectory = tempDir,
                HeartbeatIntervalSeconds = 5
            };
            var runtime = new AgentRuntimeState();
            var paths = AgentStoragePaths.Resolve(opts);
            var env = new FakeHostEnvironment { EnvironmentName = Environments.Development };

            var worker = new AgentLifecycleWorker(
                runtime,
                paths,
                Options.Create(opts),
                env,
                NullLogger<AgentLifecycleWorker>.Instance);

            using var cts = new CancellationTokenSource();
            await worker.StartAsync(cts.Token);
            Assert.Equal("running", runtime.CurrentState);
            Assert.False(runtime.IsStopping);

            await worker.StopAsync(CancellationToken.None);
            Assert.Equal("stopping", runtime.CurrentState);
            Assert.True(runtime.IsStopping);
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                Directory.Delete(tempDir, recursive: true);
            }
        }
    }

    [Fact]
    public async Task KestrelHost_BindsStrictlyToLoopbackAndServesHealth()
    {
        var port = GetFreeLoopbackPort();
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-kestrel-" + Guid.NewGuid().ToString("N"));

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            EnvironmentName = Environments.Production
        });

        builder.Services.Configure<AgentOptions>(opts =>
        {
            opts.BindAddress = "127.0.0.1";
            opts.Port = port;
            opts.DataDirectory = tempDir;
        });

        var resolvedOpts = new AgentOptions { Port = port, DataDirectory = tempDir };
        var paths = AgentStoragePaths.Resolve(resolvedOpts);
        paths.TryEnsureDirectories(out _);

        builder.WebHost.ConfigureKestrel(serverOptions =>
        {
            serverOptions.AddServerHeader = false;
            serverOptions.Listen(IPAddress.Loopback, port);
        });

        builder.Services.AddSingleton(paths);
        builder.Services.AddSingleton<ISecretProtector, DpapiSecretProtector>();
        builder.Services.AddSingleton<AgentRuntimeState>();
        builder.Services.AddSingleton<ISystemInfoProvider, WindowsSystemInfoProvider>();
        builder.Services.AddHostedService<AgentLifecycleWorker>();

        await using var app = builder.Build();
        app.UseMiddleware<ApiExceptionHandlingMiddleware>();
        app.UseMiddleware<LocalSecurityMiddleware>();
        app.MapAgentEndpoints();

        try
        {
            await app.StartAsync();

            using var httpClient = new HttpClient
            {
                BaseAddress = new Uri($"http://127.0.0.1:{port}")
            };

            var response = await httpClient.GetAsync("/api/agent/health");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);

            var envelope = await response.Content.ReadFromJsonAsync<ApiEnvelope<AgentHealthResponse>>(JsonOptions);
            Assert.NotNull(envelope?.Data);
            Assert.Equal("healthy", envelope.Data.Status);

            await app.StopAsync();
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
            }
        }
    }

    private static int GetFreeLoopbackPort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private sealed class FakeHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "Jiass.Agent.Tests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } =
            new Microsoft.Extensions.FileProviders.NullFileProvider();
    }
}
