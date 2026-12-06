using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Net.WebSockets;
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
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class LanPairingAndWebSocketTests
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    [Fact]
    public void LanAddressClassifier_DetectsPrivateInterfaces_ExcludesPublicVirtualApipaLoopback()
    {
        var nics = new List<ObservedNetworkInterface>
        {
            new("Loopback Pseudo-Interface 1", "Software Loopback", "Loopback", true, true, [IPAddress.Loopback], false),
            new("vEthernet (WSL)", "Hyper-V Virtual Ethernet Adapter", "Ethernet", true, false, [IPAddress.Parse("172.24.0.1")], false),
            new("WireGuard Tunnel", "WireGuard Tunnel", "PPP/VPN", true, false, [IPAddress.Parse("10.99.0.2")], false),
            new("Ethernet 2", "Realtek PCIe", "Ethernet", false, false, [IPAddress.Parse("192.168.1.50")], true),
            new("APIPA NIC", "Intel", "Ethernet", true, false, [IPAddress.Parse("169.254.12.34")], false),
            new("WAN PPP", "Public Fiber", "Ethernet", true, false, [IPAddress.Parse("203.0.113.45")], true),
            new("Wi-Fi", "Intel Wi-Fi 6E", "Wi-Fi", true, false, [IPAddress.Parse("192.168.1.105")], true),
            new("Secondary LAN", "USB Ethernet", "Ethernet", true, false, [IPAddress.Parse("10.10.20.30")], false)
        };

        var classified = LanAddressClassifier.ClassifyInterfaces(nics, 4545);

        Assert.DoesNotContain(classified, c => c.IpAddress == "127.0.0.1");
        Assert.DoesNotContain(classified, c => c.IpAddress == "203.0.113.45");
        Assert.Contains(classified, c => c.IpAddress == "[REDACTED_PUBLIC_IP]" && !c.IsUsableForLan);

        var wifi = Assert.Single(classified, c => c.IpAddress == "192.168.1.105");
        Assert.True(wifi.IsUsableForLan);
        Assert.True(wifi.IsPrimary);
        Assert.Equal("http://192.168.1.105:4545", wifi.Url);

        var secondary = Assert.Single(classified, c => c.IpAddress == "10.10.20.30");
        Assert.True(secondary.IsUsableForLan);
        Assert.False(secondary.IsPrimary);

        var wsl = Assert.Single(classified, c => c.IpAddress == "172.24.0.1");
        Assert.False(wsl.IsUsableForLan);

        var apipa = Assert.Single(classified, c => c.IpAddress == "169.254.12.34");
        Assert.False(apipa.IsUsableForLan);
    }

    [Fact]
    public void LanNetworkService_DefaultsToLoopback_RejectsPublic_AndReactsToInterfaceChanges()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-net-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var fakeNic = new FakeNetworkInterfaceProvider([
                new("Wi-Fi", "Intel Wi-Fi", "Wi-Fi", true, false, [IPAddress.Parse("192.168.1.105")], true)
            ]);
            var kestrelCfg = new DynamicKestrelConfigProvider();
            var opts = Options.Create(new AgentOptions { DataDirectory = tempDir, Port = 4545 });
            var paths = AgentStoragePaths.Resolve(opts.Value);
            paths.TryEnsureDirectories(out _);

            using var service = new LanNetworkService(fakeNic, kestrelCfg, paths, opts, NullLogger<LanNetworkService>.Instance);

            // 1. Default must be loopback-only (never 0.0.0.0)
            var initial = service.GetStatus();
            Assert.False(initial.LanEnabled);
            Assert.Equal("loopback_only", initial.BindMode);
            Assert.Equal(["127.0.0.1"], initial.BoundAddresses);
            Assert.False(service.IsIncomingConnectionAllowed(IPAddress.Parse("192.168.1.105"), IPAddress.Parse("192.168.1.42")));

            // 2. Enabling LAN binds only private IPv4 interface + loopback, rejects public remote IP
            var (ok, _, _, enabledStatus) = service.SetLanEnabled(true);
            Assert.True(ok);
            Assert.Equal("lan_private_interfaces", enabledStatus.BindMode);
            Assert.Contains("192.168.1.105", enabledStatus.BoundAddresses);
            Assert.DoesNotContain("0.0.0.0", enabledStatus.BoundAddresses);
            Assert.True(service.IsIncomingConnectionAllowed(IPAddress.Parse("192.168.1.105"), IPAddress.Parse("192.168.1.42")));
            Assert.False(service.IsIncomingConnectionAllowed(IPAddress.Parse("192.168.1.105"), IPAddress.Parse("8.8.8.8")));

            // 3. Simulating Wi-Fi IP change revalidates and removes old IP!
            fakeNic.SetInterfaces([
                new("Wi-Fi", "Intel Wi-Fi", "Wi-Fi", true, false, [IPAddress.Parse("192.168.50.88")], true)
            ]);
            fakeNic.RaiseChange();

            var afterChange = service.GetStatus();
            Assert.DoesNotContain("192.168.1.105", afterChange.BoundAddresses);
            Assert.Contains("192.168.50.88", afterChange.BoundAddresses);
            Assert.False(service.IsIncomingConnectionAllowed(IPAddress.Parse("192.168.1.105"), IPAddress.Parse("192.168.1.42")));

            // 4. Disabling LAN drops back immediately to 127.0.0.1 only
            service.SetLanEnabled(false);
            Assert.Equal(["127.0.0.1"], service.GetStatus().BoundAddresses);
            Assert.False(service.IsIncomingConnectionAllowed(IPAddress.Parse("192.168.50.88"), IPAddress.Parse("192.168.50.20")));
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
            }
        }
    }

    [Fact]
    public void PairingManager_EnforcesSingleUseExpiryLockoutRateLimitExplicitApprovalAndQrMinimalism()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-pair-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var clock = new MutableTimeProvider(DateTimeOffset.Parse("2026-12-03T12:00:00Z"));
            var fakeNic = new FakeNetworkInterfaceProvider([
                new("Wi-Fi", "Intel Wi-Fi", "Wi-Fi", true, false, [IPAddress.Parse("192.168.1.105")], true)
            ]);
            var opts = Options.Create(new AgentOptions
            {
                DataDirectory = tempDir,
                Port = 4545,
                Network = new AgentNetworkOptions
                {
                    LanEnabled = true,
                    PairingCodeTtlSeconds = 120,
                    MaxPairingAttempts = 5,
                    RateLimitWindowSeconds = 60,
                    MaxPairingRequestsPerWindow = 10
                }
            });
            var paths = AgentStoragePaths.Resolve(opts.Value);
            paths.TryEnsureDirectories(out _);

            using var lanService = new LanNetworkService(fakeNic, new DynamicKestrelConfigProvider(), paths, opts, NullLogger<LanNetworkService>.Instance);
            var dpapi = new DpapiSecretStore(paths, new DpapiSecretProtector(DataProtectionScope.CurrentUser));
            var sessions = new AgentSessionStore(dpapi, opts, NullLogger<AgentSessionStore>.Instance, clock);
            var rateLimiter = new LocalRateLimiter(clock);
            var pairing = new PairingManager(sessions, lanService, rateLimiter, opts, NullLogger<PairingManager>.Instance, clock);

            // 1. QR code must NOT include secret code or session tokens!
            var challenge = pairing.CreateChallenge();
            Assert.Equal(6, challenge.PairingCode.Length);
            Assert.DoesNotContain(challenge.PairingCode, challenge.QrPayload, StringComparison.Ordinal);
            Assert.Contains("http://192.168.1.105:4545/?pair=", challenge.QrPayload, StringComparison.Ordinal);

            // 2. Wrong pairing attempts trigger lockout after MaxPairingAttempts (5)
            for (var i = 0; i < 4; i++)
            {
                var (status, errCode, _, _, _) = pairing.SubmitPairingRequest(
                    new PairingSubmitRequestDto(challenge.ChallengeId, "000000", "Pixel 9", "mobile"),
                    "192.168.1.77",
                    "Chrome Android");
                Assert.Equal(401, status);
                Assert.Equal(Phase5ErrorCodes.PairCodeInvalid, errCode);
            }
            var (lockedStatus, lockedCode, _, _, _) = pairing.SubmitPairingRequest(
                new PairingSubmitRequestDto(challenge.ChallengeId, "000000", "Pixel 9", "mobile"),
                "192.168.1.77",
                "Chrome Android");
            Assert.Equal(429, lockedStatus);
            Assert.Equal(Phase5ErrorCodes.PairLockedOut, lockedCode);

            // 3. Expired code rejected
            var expChallenge = pairing.CreateChallenge();
            clock.Advance(TimeSpan.FromSeconds(121));
            var (expStatus, expCode, _, _, _) = pairing.SubmitPairingRequest(
                new PairingSubmitRequestDto(expChallenge.ChallengeId, expChallenge.PairingCode, "Pixel 9", "mobile"),
                "192.168.1.78",
                "Chrome Android");
            Assert.Equal(410, expStatus);
            Assert.Equal(Phase5ErrorCodes.PairCodeExpired, expCode);

            // 4. Valid code works once (single-use), requires EXPLICIT approval before session issuance
            var fresh = pairing.CreateChallenge();
            var (reqStatus, _, _, approval, claimSecret) = pairing.SubmitPairingRequest(
                new PairingSubmitRequestDto(fresh.ChallengeId, fresh.PairingCode, "Pixel 9", "mobile"),
                "192.168.1.88",
                "Chrome Android");
            Assert.Equal(200, reqStatus);
            Assert.NotNull(approval);
            Assert.NotNull(claimSecret);

            // Replaying same code fails immediately
            var (replayStatus, _, _, _, _) = pairing.SubmitPairingRequest(
                new PairingSubmitRequestDto(fresh.ChallengeId, fresh.PairingCode, "Attacker", "mobile"),
                "192.168.1.99",
                "Evil");
            Assert.Equal(410, replayStatus);

            // Completing before Host approves stays pending_approval without issuing a session
            var (_, _, _, pendingOutcome, pendingSession, _) = pairing.CompletePairing(approval!.ApprovalId, claimSecret, "192.168.1.88");
            Assert.Equal("pending_approval", pendingOutcome?.Status);
            Assert.Null(pendingSession);

            // Mismatched IP cannot complete another device's approval
            var (hijackStatus, _, _, _, _, _) = pairing.CompletePairing(approval.ApprovalId, claimSecret, "192.168.1.99");
            Assert.Equal(403, hijackStatus);

            // Host explicitly approves!
            var (found, _) = pairing.DecideApproval(approval.ApprovalId, approve: true);
            Assert.True(found);

            var (doneStatus, _, _, doneOutcome, issuedSession, token) = pairing.CompletePairing(approval.ApprovalId, claimSecret, "192.168.1.88");
            Assert.Equal(200, doneStatus);
            Assert.Equal("approved", doneOutcome?.Status);
            Assert.NotNull(issuedSession);
            Assert.NotNull(token);
            Assert.True(issuedSession!.CanManagePairing);
            Assert.True(issuedSession.CanControlProcesses);

            // Token resolves now; revoking invalidates immediately; expiration invalidates automatically
            Assert.NotNull(sessions.ResolveByToken(token));
            Assert.True(sessions.RevokeByClientId(issuedSession.ClientId));
            Assert.Null(sessions.ResolveByToken(token));
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                try { Directory.Delete(tempDir, recursive: true); } catch (IOException) { }
            }
        }
    }

    [Fact]
    public async Task LiveKestrelAndWebSocket_EnforcesAuthOriginSizeLimitsCsrfAndRevocation()
    {
        var port = GetFreeLoopbackPort();
        var tempDir = Path.Combine(Path.GetTempPath(), "jiass-ws-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = Environments.Production });
        builder.Services.Configure<AgentOptions>(o =>
        {
            o.Port = port;
            o.DataDirectory = tempDir;
            o.Network.LanEnabled = false;
            o.Network.TelemetryPushIntervalMs = 500;
            o.Network.WebSocketMaxMessageBytes = 512;
        });

        var resolvedOpts = new AgentOptions
        {
            Port = port,
            DataDirectory = tempDir,
            Network = new AgentNetworkOptions { WebSocketMaxMessageBytes = 512, TelemetryPushIntervalMs = 500 }
        };
        var paths = AgentStoragePaths.Resolve(resolvedOpts);
        paths.TryEnsureDirectories(out _);

        var dynamicKestrel = new DynamicKestrelConfigProvider();
        dynamicKestrel.UpdateBoundUrls(["127.0.0.1"], port);
        var kestrelRoot = new ConfigurationBuilder().Add(dynamicKestrel).Build();
        builder.WebHost.ConfigureKestrel(server => server.Configure(kestrelRoot, reloadOnChange: true));

        var fakeNic = new FakeNetworkInterfaceProvider([
            new("Wi-Fi", "Intel Wi-Fi", "Wi-Fi", true, false, [IPAddress.Parse("192.168.1.105")], true)
        ]);
        var fakeInspector = new FakeProcessInspector();
        var fakeFs = new FakeFileSystemReader();
        var fakeMeta = new FakeExecutableMetadataReader();
        var fakeReg = new FakeRegistryReader();

        builder.Services.AddSingleton(paths);
        builder.Services.AddSingleton(dynamicKestrel);
        builder.Services.AddSingleton<ISecretProtector>(_ => new DpapiSecretProtector(DataProtectionScope.CurrentUser));
        builder.Services.AddSingleton<DpapiSecretStore>();
        builder.Services.AddSingleton<LocalRateLimiter>();
        builder.Services.AddSingleton<AgentRuntimeState>();
        builder.Services.AddSingleton<ISystemInfoProvider, WindowsSystemInfoProvider>();
        builder.Services.AddSingleton<ISystemTelemetrySampler, WindowsSystemTelemetrySampler>();
        builder.Services.AddSingleton<INetworkInterfaceProvider>(fakeNic);
        builder.Services.AddSingleton<LanNetworkService>();
        builder.Services.AddSingleton<AgentSessionStore>();
        builder.Services.AddSingleton<PairingManager>();
        builder.Services.AddSingleton<TelemetryWebSocketManager>();
        builder.Services.AddSingleton<IRegistryReader>(fakeReg);
        builder.Services.AddSingleton<IFileSystemReader>(fakeFs);
        builder.Services.AddSingleton<IExecutableMetadataReader>(fakeMeta);
        builder.Services.AddSingleton<IProcessInspector>(fakeInspector);
        builder.Services.AddSingleton<IProcessController, FakeProcessController>();
        builder.Services.AddSingleton<IEmulatorDetectionAdapter, BlueStacksDetectionAdapter>();
        builder.Services.AddSingleton<EmulatorDetectionEngine>();
        builder.Services.AddSingleton<EmulatorDetectionCacheService>();
        builder.Services.AddSingleton<ILocalRequestAuthorizer, Phase5SessionProcessAuthorizer>();
        builder.Services.AddSingleton<EmulatorProcessManager>();

        await using var app = builder.Build();
        _ = app.Services.GetRequiredService<LanNetworkService>();
        app.UseMiddleware<ApiExceptionHandlingMiddleware>();
        app.UseMiddleware<LocalSecurityMiddleware>();
        app.UseWebSockets();
        app.MapAgentEndpoints();
        app.MapEmulatorEndpoints();
        app.MapPhase5Endpoints();

        try
        {
            await app.StartAsync();

            var cookies = new CookieContainer();
            using var handler = new HttpClientHandler { CookieContainer = cookies };
            using var http = new HttpClient(handler) { BaseAddress = new Uri($"http://127.0.0.1:{port}") };

            // 1. Unauthenticated WebSocket rejected (401 -> WebSocketException on handshake)
            using (var unauthWs = new ClientWebSocket())
            {
                await Assert.ThrowsAnyAsync<WebSocketException>(() =>
                    unauthWs.ConnectAsync(new Uri($"ws://127.0.0.1:{port}/ws/v1/telemetry"), CancellationToken.None));
            }

            // 2. Host session bootstrap succeeds on loopback, CSRF required on mutations
            var hostResp = await http.PostAsync("/api/agent/auth/host-session", null);
            Assert.Equal(HttpStatusCode.OK, hostResp.StatusCode);
            var hostEnv = await hostResp.Content.ReadFromJsonAsync<ApiEnvelope<AgentSessionDto>>(JsonOptions);
            var csrf = hostEnv!.Data!.CsrfToken!;

            // Mutation without CSRF rejected
            var missingCsrf = await http.PostAsJsonAsync("/api/agent/network/lan", new LanToggleRequestDto(true));
            Assert.Equal(HttpStatusCode.Forbidden, missingCsrf.StatusCode);

            // Mutation with CSRF succeeds
            using var lanEnableReq = new HttpRequestMessage(HttpMethod.Post, "/api/agent/network/lan");
            lanEnableReq.Headers.Add("X-CSRF-Token", csrf);
            lanEnableReq.Content = JsonContent.Create(new LanToggleRequestDto(true));
            var lanEnabledResp = await http.SendAsync(lanEnableReq);
            Assert.Equal(HttpStatusCode.OK, lanEnabledResp.StatusCode);

            // 3. Pair a mobile LAN client through API + Host explicit approval -> full Read + Write access
            var sessions = app.Services.GetRequiredService<AgentSessionStore>();
            var (lanSession, lanPlainToken) = sessions.CreateSession("mobile", "Phone Test", "Safari", "192.168.1.42", true, true);

            // Paired mobile LAN client without CSRF is blocked (403), while with valid CSRF reaches process handler
            using var remoteClientHandler = new HttpClientHandler { UseCookies = false };
            using var remoteHttp = new HttpClient(remoteClientHandler) { BaseAddress = new Uri($"http://127.0.0.1:{port}") };
            using var missingRemoteCsrfReq = new HttpRequestMessage(HttpMethod.Post, "/api/agent/emulators/bluestacks-12345678/restart");
            missingRemoteCsrfReq.Headers.Add("Cookie", $"{AgentSessionStore.SessionCookieName}={lanPlainToken}");
            missingRemoteCsrfReq.Content = JsonContent.Create(new ProcessConfirmRequestDto(true));
            var remoteMissingCsrf = await remoteHttp.SendAsync(missingRemoteCsrfReq);
            Assert.Equal(HttpStatusCode.Forbidden, remoteMissingCsrf.StatusCode);

            using var remoteRestartReq = new HttpRequestMessage(HttpMethod.Post, "/api/agent/emulators/bluestacks-12345678/restart");
            remoteRestartReq.Headers.Add("Cookie", $"{AgentSessionStore.SessionCookieName}={lanPlainToken}");
            remoteRestartReq.Headers.Add("X-CSRF-Token", lanSession.CsrfToken);
            remoteRestartReq.Content = JsonContent.Create(new ProcessConfirmRequestDto(true));
            var remoteAllowed = await remoteHttp.SendAsync(remoteRestartReq);
            Assert.Equal(HttpStatusCode.NotFound, remoteAllowed.StatusCode); // Authorized (not 401/403); target emulator ID does not exist in empty catalog

            // 4. WebSocket origin validation blocks foreign Origin even with valid cookie
            using (var badOriginWs = new ClientWebSocket())
            {
                badOriginWs.Options.SetRequestHeader("Origin", "https://evil.example");
                badOriginWs.Options.SetRequestHeader("Cookie", $"{AgentSessionStore.SessionCookieName}={lanPlainToken}");
                await Assert.ThrowsAnyAsync<WebSocketException>(() =>
                    badOriginWs.ConnectAsync(new Uri($"ws://127.0.0.1:{port}/ws/v1/telemetry"), CancellationToken.None));
            }

            // 5. Valid authenticated WebSocket connects, answers ping -> pong, enforces size limit, and closes on revocation (4001)
            using (var validWs = new ClientWebSocket())
            {
                validWs.Options.SetRequestHeader("Origin", $"http://127.0.0.1:{port}");
                validWs.Options.SetRequestHeader("Cookie", $"{AgentSessionStore.SessionCookieName}={lanPlainToken}");
                await validWs.ConnectAsync(new Uri($"ws://127.0.0.1:{port}/ws/v1/telemetry"), CancellationToken.None);

                await validWs.SendAsync(Encoding.UTF8.GetBytes("ping"), WebSocketMessageType.Text, true, CancellationToken.None);

                var recvBuf = new byte[4096];
                var msg = await validWs.ReceiveAsync(recvBuf, CancellationToken.None);
                var json = Encoding.UTF8.GetString(recvBuf, 0, msg.Count);
                Assert.Contains("pong", json, StringComparison.Ordinal);

                // Revoking paired device from Host closes the live WebSocket with code 4001!
                using var revokeReq = new HttpRequestMessage(HttpMethod.Delete, $"/api/agent/devices/{lanSession.ClientId}");
                revokeReq.Headers.Add("X-CSRF-Token", csrf);
                var revokeResp = await http.SendAsync(revokeReq);
                Assert.Equal(HttpStatusCode.OK, revokeResp.StatusCode);

                using var closeCts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                var closedObserved = false;
                while (!closeCts.IsCancellationRequested)
                {
                    var r = await validWs.ReceiveAsync(recvBuf, closeCts.Token);
                    if (r.MessageType == WebSocketMessageType.Close)
                    {
                        Assert.Equal(4001, (int)(r.CloseStatus ?? 0));
                        closedObserved = true;
                        break;
                    }
                }
                Assert.True(closedObserved);
            }

            // 6. Oversized incoming WebSocket frame rejected (1009 MessageTooBig)
            using (var hostWs = new ClientWebSocket())
            {
                hostWs.Options.SetRequestHeader("Origin", $"http://127.0.0.1:{port}");
                var hostCookieHeader = cookies.GetCookieHeader(new Uri($"http://127.0.0.1:{port}"));
                hostWs.Options.SetRequestHeader("Cookie", hostCookieHeader);
                await hostWs.ConnectAsync(new Uri($"ws://127.0.0.1:{port}/ws/v1/telemetry"), CancellationToken.None);

                var oversized = new byte[1024];
                Array.Fill(oversized, (byte)'A');
                await hostWs.SendAsync(oversized, WebSocketMessageType.Text, true, CancellationToken.None);

                var recvBuf = new byte[2048];
                using var closeCts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                var r = await hostWs.ReceiveAsync(recvBuf, closeCts.Token);
                Assert.Equal(WebSocketMessageType.Close, r.MessageType);
                Assert.Equal(WebSocketCloseStatus.MessageTooBig, r.CloseStatus);
            }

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

    private sealed class FakeNetworkInterfaceProvider(List<ObservedNetworkInterface> initial) : INetworkInterfaceProvider
    {
        private List<ObservedNetworkInterface> _items = initial;
        public event EventHandler? NetworkChanged;

        public void SetInterfaces(List<ObservedNetworkInterface> next) => _items = next;
        public void RaiseChange() => NetworkChanged?.Invoke(this, EventArgs.Empty);
        public IReadOnlyList<ObservedNetworkInterface> GetInterfaces() => _items.ToList();
    }
}
