using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class AgentWebApplicationFactory : WebApplicationFactory<Program>, IDisposable
{
    private readonly string _tempDataDir =
        Path.Combine(Path.GetTempPath(), "jiass-agent-test-" + Guid.NewGuid().ToString("N"));

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureAppConfiguration((_, configBuilder) =>
        {
            configBuilder.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Agent:DataDirectory"] = _tempDataDir,
                ["Agent:Security:AllowPortlessLocalhostInTests"] = "true",
                ["Agent:RequestBodyLimitBytes"] = "4096"
            });
        });
    }

    public new void Dispose()
    {
        base.Dispose();
        if (Directory.Exists(_tempDataDir))
        {
            try
            {
                Directory.Delete(_tempDataDir, recursive: true);
            }
            catch (IOException)
            {
                // Best-effort temp cleanup.
            }
        }
    }
}

public sealed class AgentEndpointsTests
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task HealthEndpoint_ReturnsHealthyReadyEnvelope()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/agent/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());

        var envelope = await response.Content.ReadFromJsonAsync<ApiEnvelope<AgentHealthResponse>>(JsonOptions);
        Assert.NotNull(envelope);
        Assert.True(envelope.Ok);
        Assert.Null(envelope.Error);
        Assert.NotNull(envelope.Data);
        Assert.Equal("healthy", envelope.Data.Status);
        Assert.True(envelope.Data.Ready);
        Assert.Equal(AgentConstants.ServiceName, envelope.Data.ServiceName);
        Assert.Equal(AgentConstants.ProtocolVersion, envelope.Data.ProtocolVersion);
        Assert.Equal("ok", envelope.Data.Checks.Dpapi);
    }

    [Fact]
    public async Task StatusEndpoint_ReturnsLoopbackRunningMetadata()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/agent/status");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var envelope = await response.Content.ReadFromJsonAsync<ApiEnvelope<AgentStatusResponse>>(JsonOptions);
        Assert.NotNull(envelope?.Data);
        Assert.True(envelope.Ok);
        Assert.Equal("running", envelope.Data.State);
        Assert.Equal("127.0.0.1", envelope.Data.BindAddress);
        Assert.Equal(4545, envelope.Data.Port);
        Assert.False(envelope.Data.LanRemoteEnabled);
        Assert.False(envelope.Data.PairingEnabled);
        Assert.True(envelope.Data.ProcessId > 0);
    }

    [Fact]
    public async Task VersionEndpoint_ReturnsProtocolAndTargetFramework()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/agent/version");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var envelope = await response.Content.ReadFromJsonAsync<ApiEnvelope<AgentVersionResponse>>(JsonOptions);
        Assert.NotNull(envelope?.Data);
        Assert.Equal(AgentConstants.ProtocolVersion, envelope.Data.ProtocolVersion);
        Assert.Equal(AgentConstants.MinSupportedProtocolVersion, envelope.Data.MinSupportedProtocolVersion);
        Assert.Equal("net10.0-windows", envelope.Data.TargetFramework);
        Assert.Equal("Windows", envelope.Data.OsPlatform);
    }

    [Fact]
    public async Task SystemInfoEndpoint_ReturnsReadOnlyHardwareSummary()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/agent/system/info");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var envelope = await response.Content.ReadFromJsonAsync<ApiEnvelope<AgentSystemInfoResponse>>(JsonOptions);
        Assert.NotNull(envelope?.Data);
        Assert.False(string.IsNullOrWhiteSpace(envelope.Data.OsVersion));
        Assert.True(envelope.Data.LogicalProcessorCount >= 1);
        Assert.True(envelope.Data.TotalRamMb > 0);
        Assert.True(envelope.Data.AvailableRamMb > 0);
        Assert.InRange(envelope.Data.MemoryLoadPercent, 0, 100);
    }

    [Fact]
    public async Task UnknownRouteAndUnsupportedMethod_ReturnJsonEnvelope()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        var notFound = await client.GetAsync("/api/agent/nonexistent/route");
        Assert.Equal(HttpStatusCode.NotFound, notFound.StatusCode);
        var notFoundEnvelope = await notFound.Content.ReadFromJsonAsync<ApiEnvelope<object>>(JsonOptions);
        Assert.NotNull(notFoundEnvelope);
        Assert.False(notFoundEnvelope.Ok);
        Assert.Equal(ApiErrorCodes.ValidationError, notFoundEnvelope.Error?.Code);

        var methodNotAllowed = await client.PostAsync("/api/agent/health", new StringContent("{}"));
        Assert.Equal(HttpStatusCode.MethodNotAllowed, methodNotAllowed.StatusCode);
        var methodEnvelope = await methodNotAllowed.Content.ReadFromJsonAsync<ApiEnvelope<object>>(JsonOptions);
        Assert.NotNull(methodEnvelope);
        Assert.False(methodEnvelope.Ok);
    }

    [Fact]
    public async Task UnexpectedQueryParamsAndOversizedRequest_AreRejected()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        var badQuery = await client.GetAsync("/api/agent/health?shell=calc");
        Assert.Equal(HttpStatusCode.BadRequest, badQuery.StatusCode);
        var badEnvelope = await badQuery.Content.ReadFromJsonAsync<ApiEnvelope<object>>(JsonOptions);
        Assert.NotNull(badEnvelope);
        Assert.Equal(ApiErrorCodes.ValidationError, badEnvelope.Error?.Code);

        var largeBody = new StringContent(new string('A', 8192));
        var tooLarge = await client.PostAsync("/api/agent/health", largeBody);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, tooLarge.StatusCode);
    }

    [Fact]
    public async Task HostAndOriginValidation_BlocksUntrustedRequests()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        using var badHostReq = new HttpRequestMessage(HttpMethod.Get, "/api/agent/health");
        badHostReq.Headers.Host = "evil.example:4545";
        var badHostResp = await client.SendAsync(badHostReq);
        Assert.Equal(HttpStatusCode.Forbidden, badHostResp.StatusCode);
        var badHostEnv = await badHostResp.Content.ReadFromJsonAsync<ApiEnvelope<object>>(JsonOptions);
        Assert.Equal(ApiErrorCodes.AuthInvalidHost, badHostEnv?.Error?.Code);

        using var badOriginReq = new HttpRequestMessage(HttpMethod.Get, "/api/agent/health");
        badOriginReq.Headers.TryAddWithoutValidation("Origin", "https://attacker.example");
        var badOriginResp = await client.SendAsync(badOriginReq);
        Assert.Equal(HttpStatusCode.Forbidden, badOriginResp.StatusCode);
        var badOriginEnv = await badOriginResp.Content.ReadFromJsonAsync<ApiEnvelope<object>>(JsonOptions);
        Assert.Equal(ApiErrorCodes.AuthCsrfBlocked, badOriginEnv?.Error?.Code);

        using var crossSiteReq = new HttpRequestMessage(HttpMethod.Get, "/api/agent/health");
        crossSiteReq.Headers.TryAddWithoutValidation("Sec-Fetch-Site", "cross-site");
        var crossSiteResp = await client.SendAsync(crossSiteReq);
        Assert.Equal(HttpStatusCode.Forbidden, crossSiteResp.StatusCode);

        using var validLocalReq = new HttpRequestMessage(HttpMethod.Get, "/api/agent/health");
        validLocalReq.Headers.Host = "127.0.0.1:4545";
        validLocalReq.Headers.TryAddWithoutValidation("Origin", "http://127.0.0.1:4545");
        var validLocalResp = await client.SendAsync(validLocalReq);
        Assert.Equal(HttpStatusCode.OK, validLocalResp.StatusCode);
    }

    [Fact]
    public async Task EmulatorsEndpoint_ScansRealHostEnvironmentSafely()
    {
        using var factory = new AgentWebApplicationFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/agent/emulators");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var envelope = await response.Content.ReadFromJsonAsync<ApiEnvelope<EmulatorCatalogDto>>(JsonOptions);
        Assert.NotNull(envelope?.Data);
        Assert.True(envelope.Ok);
        Assert.NotNull(envelope.Data.Emulators);
    }
}
