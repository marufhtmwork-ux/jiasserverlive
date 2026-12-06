using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Jiass.Agent.Api;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Networking;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Org.BouncyCastle.Crypto.Generators;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Crypto.Signers;
using Org.BouncyCastle.Security;
using Org.BouncyCastle.X509;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class CloudLicenseAndUpdateTests
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    [Fact]
    public void Ed25519Verifier_ValidatesValidJwtAndReleaseSignature_RejectsTamperedAndExpired()
    {
        var (priv, spkiB64) = GenerateEd25519KeyPair();

        var validJwt = CreateSignedJwt(priv, new
        {
            licenseId = "lic_123",
            deviceId = "dev_456",
            nbf = DateTimeOffset.UtcNow.AddMinutes(-5).ToUnixTimeSeconds(),
            exp = DateTimeOffset.UtcNow.AddHours(24).ToUnixTimeSeconds()
        });

        var ok = Ed25519SignatureVerifier.VerifyLicenseLeaseJwt(validJwt, spkiB64);
        Assert.True(ok.IsValid);
        Assert.Equal("dev_456", ok.SubjectDeviceId);

        // Tamper payload -> must fail signature verification
        var parts = validJwt.Split('.');
        var tampered = $"{parts[0]}.{Base64UrlEncode(Encoding.UTF8.GetBytes("{\"deviceId\":\"evil\"}"))}." + parts[2];
        var badSig = Ed25519SignatureVerifier.VerifyLicenseLeaseJwt(tampered, spkiB64);
        Assert.False(badSig.IsValid);

        // Expired lease -> must fail cleanly
        var expiredJwt = CreateSignedJwt(priv, new
        {
            licenseId = "lic_123",
            deviceId = "dev_456",
            exp = DateTimeOffset.UtcNow.AddHours(-1).ToUnixTimeSeconds()
        });
        var expRes = Ed25519SignatureVerifier.VerifyLicenseLeaseJwt(expiredJwt, spkiB64);
        Assert.False(expRes.IsValid);
        Assert.Contains("expired", expRes.ErrorReason ?? string.Empty, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CloudLicenseService_ActivatesStoresInDpapi_VerifiesOfflineLease_AndDeactivatesCleanly()
    {
        var (priv, spkiB64) = GenerateEd25519KeyPair();
        var tempDir = Path.Combine(Path.GetTempPath(), $"jiass-lic-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempDir);

        try
        {
            var leaseJwt = CreateSignedJwt(priv, new
            {
                licenseId = "lic_test_01",
                deviceId = "dev_test_01",
                exp = DateTimeOffset.UtcNow.AddHours(12).ToUnixTimeSeconds()
            });

            var opts = Options.Create(new AgentOptions
            {
                DataDirectory = tempDir,
                Cloud = new AgentCloudOptions
                {
                    CloudBaseUrl = "https://jiasserver.pages.dev",
                    LeaseEd25519PublicKeyBase64 = spkiB64
                }
            });
            var storage = AgentStoragePaths.Resolve(opts.Value);
            var secretStore = new DpapiSecretStore(storage, new DpapiSecretProtector(DataProtectionScope.CurrentUser));
            var cloudClient = new FakeCloudApiClient
            {
                ActivateHandler = (_, _) => Task.FromResult<(bool, CloudActivateResponse?, string?, string?)>((
                    true,
                    new CloudActivateResponse(
                        "dev_test_01",
                        "super-secret-device-token",
                        leaseJwt,
                        DateTimeOffset.UtcNow.AddHours(12).ToString("O"),
                        new CloudLicenseSummary("lic_test_01", "JIASS-••••-••••-AB12", "Pro", 3, null, "active")),
                    null,
                    null))
            };

            var svc = new CloudLicenseService(
                secretStore,
                cloudClient,
                new WindowsSystemInfoProvider(),
                new AgentRuntimeState(),
                new FakeRegistryReader(),
                opts,
                NullLogger<CloudLicenseService>.Instance);

            Assert.Equal("unlicensed", svc.GetStatus().Status);

            var (ok, _, status) = await svc.ActivateAsync("JIASS-AAAA-BBBB-AB12");
            Assert.True(ok);
            Assert.Equal("active", status.Status);
            Assert.Equal("dev_test_01", status.DeviceId);
            Assert.True(status.LeaseVerifiedOffline);

            // Confirm DPAPI file on disk does NOT contain plaintext deviceSecret
            var dpapiFile = Path.Combine(storage.SecretsDirectory, "cloud-license-state.dpapi");
            Assert.True(File.Exists(dpapiFile));
            var diskBytes = await File.ReadAllTextAsync(dpapiFile);
            Assert.DoesNotContain("super-secret-device-token", diskBytes, StringComparison.Ordinal);

            // Simulate offline mode (HttpRequestException) -> offline Ed25519 lease still verifies!
            cloudClient.ThrowOffline = true;
            var (syncOk, _, offlineStatus) = await svc.SyncLeaseAsync();
            Assert.True(syncOk);
            Assert.True(offlineStatus.LeaseVerifiedOffline);

            // Deactivate removes DPAPI credentials cleanly
            var afterDeactivate = await svc.DeactivateAsync();
            Assert.Equal("unlicensed", afterDeactivate.Status);
            Assert.False(File.Exists(dpapiFile));
        }
        finally
        {
            if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true);
        }
    }

    [Fact]
    public async Task AgentUpdateService_EnforcesEd25519SignatureSha256Integrity_BlocksDowngradeAndUnsafeInputs()
    {
        var (priv, spkiB64) = GenerateEd25519KeyPair();
        var tempDir = Path.Combine(Path.GetTempPath(), $"jiass-upd-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempDir);

        try
        {
            var opts = Options.Create(new AgentOptions
            {
                DataDirectory = tempDir,
                Cloud = new AgentCloudOptions
                {
                    CloudBaseUrl = "https://jiasserver.pages.dev",
                    ReleaseEd25519PublicKeyBase64 = spkiB64
                }
            });
            var storage = AgentStoragePaths.Resolve(opts.Value);
            var runtime = new AgentRuntimeState(); // v1.0.0
            var cloudClient = new FakeCloudApiClient();
            var svc = new AgentUpdateService(runtime, storage, cloudClient, opts, NullLogger<AgentUpdateService>.Instance);

            var packageBytes = Encoding.UTF8.GetBytes("MSI_PAYLOAD_V1_1_0");
            var sha256 = Convert.ToHexStringLower(SHA256.HashData(packageBytes));

            var goodManifest = new AgentUpdateManifestDto(
                Version: "1.1.0",
                Channel: "stable",
                FileName: "JiassEmulatorOptimizer-1.1.0-win-x64.msi",
                FileSizeMb: 42.5,
                DownloadUrl: "https://jiasserver.pages.dev/downloads/JiassEmulatorOptimizer-1.1.0-win-x64.msi",
                Sha256Checksum: sha256,
                SignatureBase64: SignManifest(priv, "1.1.0", "stable", "JiassEmulatorOptimizer-1.1.0-win-x64.msi", sha256, "10.0.19041"),
                SignatureAlgorithm: "Ed25519",
                MinOsVersion: "10.0.19041",
                ReleaseNotes: "Phase 7 update",
                IsMandatory: false,
                PublishedAt: DateTimeOffset.UtcNow.ToString("O"));

            // 1. Valid manifest passes signature + compatibility checks
            var eval = svc.EvaluateManifest(goodManifest);
            Assert.True(eval.UpdateAvailable);
            Assert.True(eval.SignatureVerified);
            Assert.True(eval.CompatibilityOk);
            Assert.False(eval.AuthenticodeSigned);

            // 2. Tampered package bytes fail SHA-256 verification
            var (tamperOk, tamperCode, _, _) = await svc.StageVerifiedPackageAsync(goodManifest, Encoding.UTF8.GetBytes("TAMPERED"));
            Assert.False(tamperOk);
            Assert.Equal(CloudAndUpdateErrorCodes.UpdHashMismatch, tamperCode);

            // 3. Valid package stages cleanly and writes rollback.json
            var (stageOk, _, stagedPath, stagedStatus) = await svc.StageVerifiedPackageAsync(goodManifest, packageBytes);
            Assert.True(stageOk);
            Assert.NotNull(stagedPath);
            Assert.True(File.Exists(stagedPath));
            Assert.True(stagedStatus.HashVerified);
            Assert.True(stagedStatus.RollbackAvailable);
            Assert.Equal("1.1.0", stagedStatus.StagedVersion);

            // 4. Forged Ed25519 signature rejected
            var badSigManifest = goodManifest with { SignatureBase64 = Convert.ToBase64String(new byte[64]) };
            var badSigEval = svc.EvaluateManifest(badSigManifest);
            Assert.False(badSigEval.SignatureVerified);
            Assert.Contains(CloudAndUpdateErrorCodes.UpdInvalidSignature, badSigEval.LastError);

            // 5. Downgrade blocked
            var downgradeManifest = goodManifest with
            {
                Version = "0.2.0",
                SignatureBase64 = SignManifest(priv, "0.2.0", "stable", goodManifest.FileName, sha256, "10.0.19041")
            };
            var downEval = svc.EvaluateManifest(downgradeManifest);
            Assert.False(downEval.SignatureVerified);
            Assert.Contains(CloudAndUpdateErrorCodes.UpdDowngradeBlocked, downEval.LastError);

            // 6. Non-HTTPS URL blocked
            var httpUrlEval = svc.EvaluateManifest(goodManifest with { DownloadUrl = "http://jiasserver.pages.dev/pkg.msi" });
            Assert.False(httpUrlEval.SignatureVerified);

            // 7. Future OS version blocked
            var futureOsEval = svc.EvaluateManifest(goodManifest with { MinOsVersion = "99.0.0" });
            Assert.False(futureOsEval.CompatibilityOk);
            Assert.Contains(CloudAndUpdateErrorCodes.UpdIncompatibleOs, futureOsEval.LastError);

            // 8. Filename path traversal blocked
            var traversalManifest = goodManifest with
            {
                FileName = "..\\evil.msi",
                SignatureBase64 = SignManifest(priv, "1.1.0", "stable", "..\\evil.msi", sha256, "10.0.19041")
            };
            var (travOk, _, _, _) = await svc.StageVerifiedPackageAsync(traversalManifest, packageBytes);
            Assert.False(travOk);
        }
        finally
        {
            if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true);
        }
    }

    [Fact]
    public async Task HttpPhase7Endpoints_AndStaticSpaPackaging_EnforceAuthCsrfAndApi404()
    {
        var (priv, spkiB64) = GenerateEd25519KeyPair();
        var port = GetFreeLoopbackPort();
        var tempRoot = Path.Combine(Path.GetTempPath(), $"jiass-p7http-{Guid.NewGuid():N}");
        var dataDir = Path.Combine(tempRoot, "data");
        var webRoot = Path.Combine(tempRoot, "wwwroot");
        Directory.CreateDirectory(dataDir);
        Directory.CreateDirectory(Path.Combine(webRoot, "assets"));
        await File.WriteAllTextAsync(Path.Combine(webRoot, "index.html"), "<!doctype html><html><body>JIASS SPA<script type=\"module\" crossorigin src=\"/assets/app.js\"></script></body></html>");
        await File.WriteAllTextAsync(Path.Combine(webRoot, "assets", "app.js"), "console.log('jiass');");

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            EnvironmentName = "Production",
            ContentRootPath = tempRoot,
            WebRootPath = Directory.Exists(webRoot) ? webRoot : null
        });

        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, port));
        builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase);
        builder.Services.Configure<AgentOptions>(o =>
        {
            o.Port = port;
            o.DataDirectory = dataDir;
            o.Logging.Enabled = false;
            o.Cloud = new AgentCloudOptions
            {
                CloudBaseUrl = "https://jiasserver.pages.dev",
                ReleaseEd25519PublicKeyBase64 = spkiB64,
                LeaseEd25519PublicKeyBase64 = spkiB64
            };
        });

        var storage = AgentStoragePaths.Resolve(new AgentOptions { DataDirectory = dataDir });
        storage.TryEnsureDirectories(out _);
        builder.Services.AddSingleton(storage);
        builder.Services.AddSingleton<ISecretProtector>(_ => new DpapiSecretProtector(DataProtectionScope.CurrentUser));
        builder.Services.AddSingleton<DpapiSecretStore>();
        builder.Services.AddSingleton<LocalRateLimiter>();
        builder.Services.AddSingleton<AgentRuntimeState>();
        var dynamicKestrel = new DynamicKestrelConfigProvider();
        dynamicKestrel.UpdateBoundUrls([AgentConstants.LoopbackBindAddress], port);
        builder.Services.AddSingleton(dynamicKestrel);
        builder.Services.AddSingleton<ISystemInfoProvider, WindowsSystemInfoProvider>();
        builder.Services.AddSingleton<ISystemTelemetrySampler, WindowsSystemTelemetrySampler>();
        builder.Services.AddSingleton<INetworkInterfaceProvider, WindowsNetworkInterfaceProvider>();
        builder.Services.AddSingleton<LanNetworkService>();
        builder.Services.AddSingleton<AgentSessionStore>();
        builder.Services.AddSingleton<PairingManager>();
        builder.Services.AddSingleton<TelemetryWebSocketManager>();
        builder.Services.AddSingleton<IRegistryReader, FakeRegistryReader>();
        builder.Services.AddSingleton<IFileSystemReader, WindowsFileSystemReader>();
        builder.Services.AddSingleton<IExecutableMetadataReader, WindowsExecutableMetadataReader>();
        builder.Services.AddSingleton<IProcessInspector, WindowsProcessInspector>();
        builder.Services.AddSingleton<EmulatorDetectionEngine>();
        builder.Services.AddSingleton<EmulatorDetectionCacheService>();
        builder.Services.AddSingleton<ICloudApiClient>(new FakeCloudApiClient
        {
            LatestRelease = new AgentUpdateManifestDto(
                "1.2.0", "stable", "JiassEmulatorOptimizer-1.2.0-win-x64.msi", 40.0,
                "https://jiasserver.pages.dev/dl/1.2.0.msi", new string('a', 64),
                SignManifest(priv, "1.2.0", "stable", "JiassEmulatorOptimizer-1.2.0-win-x64.msi", new string('a', 64), "10.0.19041"),
                "Ed25519", "10.0.19041", "Notes", false, DateTimeOffset.UtcNow.ToString("O"))
        });
        builder.Services.AddSingleton<CloudLicenseService>();
        builder.Services.AddSingleton<AgentUpdateService>();

        await using var app = builder.Build();
        app.UseMiddleware<ApiExceptionHandlingMiddleware>();
        app.UseMiddleware<LocalSecurityMiddleware>();
        app.Use(async (context, next) =>
        {
            if (!context.Request.Path.StartsWithSegments("/api") && !context.Request.Path.StartsWithSegments("/ws"))
            {
                context.Response.Headers["Content-Security-Policy"] = "default-src 'self'";
            }
            await next();
        });
        var webRootProvider = new PhysicalFileProvider(webRoot);
        app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = webRootProvider });
        app.UseStaticFiles(new StaticFileOptions { FileProvider = webRootProvider });
        app.MapAgentEndpoints();
        app.MapPhase5Endpoints();
        app.MapPhase7Endpoints();
        app.MapFallbackToFile("{*path:regex(^(?!(?:api|ws|assets)(?:/|$))[^.]*$)}", "index.html");

        try
        {
            await app.StartAsync();

            var cookies = new CookieContainer();
            using var handler = new HttpClientHandler { CookieContainer = cookies };
            using var client = new HttpClient(handler) { BaseAddress = new Uri($"http://127.0.0.1:{port}") };

            // 1. Root serves dashboard index.html with CSP and serves /assets/* cleanly
            var rootRes = await client.GetAsync("/");
            Assert.Equal(HttpStatusCode.OK, rootRes.StatusCode);
            Assert.True(rootRes.Headers.Contains("Content-Security-Policy"));
            Assert.Contains("JIASS SPA", await rootRes.Content.ReadAsStringAsync());

            var assetRes = await client.GetAsync("/assets/app.js");
            Assert.Equal(HttpStatusCode.OK, assetRes.StatusCode);
            Assert.Contains("console.log", await assetRes.Content.ReadAsStringAsync());

            // 2. Unauthenticated API call fails closed with 401
            var unauth = await client.GetAsync("/api/agent/license/status");
            Assert.Equal(HttpStatusCode.Unauthorized, unauth.StatusCode);

            // 3. Unknown /api/* still returns 404 (not SPA fallback index.html)
            var apiNotFound = await client.GetAsync("/api/agent/nonexistent");
            Assert.Equal(HttpStatusCode.NotFound, apiNotFound.StatusCode);

            // 4. Bootstrap Host session -> check updates succeeds with CSRF
            var hostBoot = await client.PostAsync("/api/agent/auth/host-session", null);
            Assert.Equal(HttpStatusCode.OK, hostBoot.StatusCode);
            var sessEnv = await hostBoot.Content.ReadFromJsonAsync<ApiEnvelope<AgentSessionDto>>(JsonOptions);
            var csrf = sessEnv!.Data!.CsrfToken!;

            var updNoCsrf = await client.PostAsync("/api/agent/updates/check", null);
            Assert.Equal(HttpStatusCode.Forbidden, updNoCsrf.StatusCode);

            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/agent/updates/check");
            req.Headers.Add("X-CSRF-Token", csrf);
            var updOk = await client.SendAsync(req);
            Assert.Equal(HttpStatusCode.OK, updOk.StatusCode);
            var updEnv = await updOk.Content.ReadFromJsonAsync<ApiEnvelope<AgentUpdateStatusDto>>(JsonOptions);
            Assert.True(updEnv!.Data!.UpdateAvailable);
            Assert.True(updEnv.Data.SignatureVerified);
        }
        finally
        {
            await app.StopAsync();
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, recursive: true);
        }
    }

    private static (Ed25519PrivateKeyParameters PrivateKey, string SpkiBase64) GenerateEd25519KeyPair()
    {
        var gen = new Ed25519KeyPairGenerator();
        gen.Init(new Ed25519KeyGenerationParameters(new SecureRandom()));
        var kp = gen.GenerateKeyPair();
        var spki = SubjectPublicKeyInfoFactory.CreateSubjectPublicKeyInfo(kp.Public).GetEncoded();
        return ((Ed25519PrivateKeyParameters)kp.Private, Convert.ToBase64String(spki));
    }

    private static string CreateSignedJwt(Ed25519PrivateKeyParameters priv, object payloadObj)
    {
        var header = Base64UrlEncode(Encoding.UTF8.GetBytes("{\"alg\":\"EdDSA\",\"typ\":\"JWT\"}"));
        var payload = Base64UrlEncode(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payloadObj, JsonOptions)));
        var input = Encoding.UTF8.GetBytes($"{header}.{payload}");
        var signer = new Ed25519Signer();
        signer.Init(true, priv);
        signer.BlockUpdate(input, 0, input.Length);
        return $"{header}.{payload}.{Base64UrlEncode(signer.GenerateSignature())}";
    }

    private static string SignManifest(
        Ed25519PrivateKeyParameters priv,
        string version,
        string channel,
        string fileName,
        string sha256,
        string minOs)
    {
        var msg = Encoding.UTF8.GetBytes($"{version}|{channel}|{fileName}|{sha256.ToLowerInvariant()}|{minOs}");
        var signer = new Ed25519Signer();
        signer.Init(true, priv);
        signer.BlockUpdate(msg, 0, msg.Length);
        return Convert.ToBase64String(signer.GenerateSignature());
    }

    private static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');

    private static int GetFreeLoopbackPort()
    {
        using var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        return ((IPEndPoint)l.LocalEndpoint).Port;
    }

    private sealed class FakeCloudApiClient : ICloudApiClient
    {
        public bool ThrowOffline { get; set; }
        public AgentUpdateManifestDto? LatestRelease { get; set; }
        public Func<object, CancellationToken, Task<(bool, CloudActivateResponse?, string?, string?)>>? ActivateHandler { get; set; }

        public Task<(bool Ok, CloudActivateResponse? Data, string? ErrorCode, string? ErrorMessage)> ActivateAsync(
            object payload, CancellationToken cancellationToken) =>
            ActivateHandler is not null
                ? ActivateHandler(payload, cancellationToken)
                : Task.FromResult<(bool, CloudActivateResponse?, string?, string?)>((false, null, "NOT_CONFIGURED", "Unconfigured"));

        public Task<(bool Ok, CloudHeartbeatResponse? Data, string? ErrorCode, string? ErrorMessage)> HeartbeatAsync(
            string deviceId, string deviceSecret, object payload, CancellationToken cancellationToken)
        {
            if (ThrowOffline) throw new HttpRequestException("Simulated offline");
            return Task.FromResult<(bool, CloudHeartbeatResponse?, string?, string?)>((false, null, "UNCONFIGURED", "Unconfigured"));
        }

        public Task<bool> DeactivateAsync(string deviceId, string deviceSecret, CancellationToken cancellationToken) =>
            Task.FromResult(!ThrowOffline);

        public Task<(bool Ok, AgentUpdateManifestDto? Release, string? ErrorMessage)> GetLatestReleaseAsync(
            string channel, CancellationToken cancellationToken) =>
            Task.FromResult((true, LatestRelease, (string?)null));
    }
}
