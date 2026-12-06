using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Emulators.Optimization;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Networking;

public sealed class TelemetryWebSocketManager : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private const int RevokedCloseCode = 4001;

    private sealed class ConnectedClient(
        string connectionId,
        string clientId,
        string clientType,
        DateTimeOffset expiresAtUtc,
        WebSocket socket)
    {
        public string ConnectionId { get; } = connectionId;
        public string ClientId { get; } = clientId;
        public string ClientType { get; } = clientType;
        public DateTimeOffset ExpiresAtUtc { get; } = expiresAtUtc;
        public WebSocket Socket { get; } = socket;
        public SemaphoreSlim SendLock { get; } = new(1, 1);
    }

    private readonly ConcurrentDictionary<string, ConnectedClient> _clients = new(StringComparer.Ordinal);
    private readonly AgentSessionStore _sessionStore;
    private readonly PairingManager _pairingManager;
    private readonly LanNetworkService _lanService;
    private readonly LocalRateLimiter _rateLimiter;
    private readonly IOptions<AgentOptions> _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<TelemetryWebSocketManager> _logger;

    public int ConnectedClientCount => _clients.Count;

    public TelemetryWebSocketManager(
        AgentSessionStore sessionStore,
        PairingManager pairingManager,
        LanNetworkService lanService,
        LocalRateLimiter rateLimiter,
        IOptions<AgentOptions> options,
        ILogger<TelemetryWebSocketManager> logger,
        TimeProvider? timeProvider = null)
    {
        _sessionStore = sessionStore;
        _pairingManager = pairingManager;
        _lanService = lanService;
        _rateLimiter = rateLimiter;
        _options = options;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;

        _sessionStore.ClientRevoked += OnClientRevoked;
        _pairingManager.ApprovalRequested += OnApprovalRequested;
        _lanService.StatusChanged += OnNetworkStatusChanged;
    }

    public async Task HandleConnectionAsync(
        HttpContext context,
        AgentSessionRecord session,
        CancellationToken hostStoppingToken)
    {
        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        var connId = ConstantTimeSecurity.GenerateRandomToken(16);
        var client = new ConnectedClient(
            connId,
            session.ClientId,
            session.ClientType,
            session.ExpiresAtUtc,
            socket);

        _clients[connId] = client;
        _logger.LogInformation(
            "WebSocket telemetry client connected | ConnId={ConnId} | ClientId={ClientId} | Type={ClientType}",
            connId,
            session.ClientId,
            session.ClientType);

        var maxMessageBytes = Math.Clamp(_options.Value.Network.WebSocketMaxMessageBytes, 512, 65536);
        var buffer = new byte[maxMessageBytes + 1];

        try
        {
            while (!hostStoppingToken.IsCancellationRequested && socket.State == WebSocketState.Open)
            {
                // Verify session is still valid & non-revoked cleanly on every loop cycle
                if (_timeProvider.GetUtcNow() >= client.ExpiresAtUtc ||
                    (client.ClientType != "host" && !_lanService.IsLanEnabled))
                {
                    await CloseClientAsync(client, RevokedCloseCode, "Session expired or LAN access disabled.", CancellationToken.None);
                    break;
                }

                var result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), hostStoppingToken);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    await CloseClientAsync(client, (int)WebSocketCloseStatus.NormalClosure, "Client closed connection.", CancellationToken.None);
                    break;
                }

                if (!result.EndOfMessage || result.Count > maxMessageBytes)
                {
                    await CloseClientAsync(client, (int)WebSocketCloseStatus.MessageTooBig, "Incoming WebSocket message exceeds maximum size limit.", CancellationToken.None);
                    break;
                }

                var (rateAllowed, _) = _rateLimiter.TryConsume($"ws-msg:{connId}", maxRequests: 20, windowSeconds: 10);
                if (!rateAllowed)
                {
                    await CloseClientAsync(client, (int)WebSocketCloseStatus.PolicyViolation, "WebSocket incoming message rate limit exceeded.", CancellationToken.None);
                    break;
                }

                if (result.MessageType == WebSocketMessageType.Text)
                {
                    var text = Encoding.UTF8.GetString(buffer, 0, result.Count).Trim();
                    if (string.Equals(text, "ping", StringComparison.OrdinalIgnoreCase) ||
                        text.Contains("\"ping\"", StringComparison.OrdinalIgnoreCase))
                    {
                        var pong = new TelemetryWsEventDto("pong", DateTimeOffset.UtcNow.ToString("O"), null);
                        await SendJsonToClientAsync(client, JsonSerializer.Serialize(pong, JsonOptions), hostStoppingToken);
                    }
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Normal disconnect/shutdown
        }
        catch (WebSocketException)
        {
            // Abrupt client socket disconnect
        }
        finally
        {
            _clients.TryRemove(connId, out _);
            client.SendLock.Dispose();
            _logger.LogInformation("WebSocket telemetry client disconnected | ConnId={ConnId}", connId);
        }
    }

    public async Task BroadcastEventAsync(
        TelemetryWsEventDto evt,
        bool hostOnly = false,
        CancellationToken cancellationToken = default)
    {
        if (_clients.IsEmpty)
        {
            return;
        }

        var json = JsonSerializer.Serialize(evt, JsonOptions);
        var now = _timeProvider.GetUtcNow();

        foreach (var kv in _clients)
        {
            var client = kv.Value;
            if (hostOnly && !string.Equals(client.ClientType, "host", StringComparison.Ordinal))
            {
                continue;
            }

            if (now >= client.ExpiresAtUtc || (client.ClientType != "host" && !_lanService.IsLanEnabled))
            {
                await CloseClientAsync(client, RevokedCloseCode, "Session expired or LAN access disabled.", cancellationToken);
                continue;
            }

            await SendJsonToClientAsync(client, json, cancellationToken);
        }
    }

    private void OnClientRevoked(object? sender, string revokedClientId)
    {
        _ = Task.Run(async () =>
        {
            foreach (var client in _clients.Values.Where(c =>
                         string.Equals(c.ClientId, revokedClientId, StringComparison.Ordinal)))
            {
                await CloseClientAsync(client, RevokedCloseCode, "Client session revoked by host.", CancellationToken.None);
            }
        });
    }

    private void OnApprovalRequested(object? sender, PendingPairingApprovalDto approval)
    {
        // Only broadcast pairing approval alerts to authenticated Host PC browser!
        var evt = new TelemetryWsEventDto(
            Type: "pairing.approval_requested",
            Timestamp: DateTimeOffset.UtcNow.ToString("O"),
            Data: approval);
        _ = BroadcastEventAsync(evt, hostOnly: false);
    }

    private void OnNetworkStatusChanged(object? sender, NetworkStatusDto status)
    {
        if (!status.LanEnabled)
        {
            _ = Task.Run(async () =>
            {
                foreach (var remote in _clients.Values.Where(c => c.ClientType != "host"))
                {
                    await CloseClientAsync(remote, RevokedCloseCode, "LAN mode disabled by host.", CancellationToken.None);
                }
            });
        }

        var evt = new TelemetryWsEventDto(
            Type: "network.status_changed",
            Timestamp: DateTimeOffset.UtcNow.ToString("O"),
            Data: status);
        _ = BroadcastEventAsync(evt, hostOnly: false);
    }

    private static async Task SendJsonToClientAsync(ConnectedClient client, string json, CancellationToken ct)
    {
        if (client.Socket.State != WebSocketState.Open)
        {
            return;
        }

        var payload = Encoding.UTF8.GetBytes(json);
        try
        {
            await client.SendLock.WaitAsync(ct);
            try
            {
                if (client.Socket.State == WebSocketState.Open)
                {
                    await client.Socket.SendAsync(new ArraySegment<byte>(payload), WebSocketMessageType.Text, true, ct);
                }
            }
            finally
            {
                client.SendLock.Release();
            }
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or ObjectDisposedException)
        {
            // Disconnect cleaned up by receive loop
        }
    }

    private static async Task CloseClientAsync(ConnectedClient client, int code, string reason, CancellationToken ct)
    {
        try
        {
            if (client.Socket.State == WebSocketState.Open || client.Socket.State == WebSocketState.CloseReceived)
            {
                await client.Socket.CloseAsync((WebSocketCloseStatus)code, reason, ct);
            }
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or ObjectDisposedException)
        {
            // Ignore closed socket
        }
    }

    public void Dispose()
    {
        _sessionStore.ClientRevoked -= OnClientRevoked;
        _pairingManager.ApprovalRequested -= OnApprovalRequested;
        _lanService.StatusChanged -= OnNetworkStatusChanged;
    }
}

public sealed class TelemetryBroadcastWorker : BackgroundService
{
    private readonly TelemetryWebSocketManager _wsManager;
    private readonly ISystemTelemetrySampler _sampler;
    private readonly EmulatorDetectionCacheService _emulatorCache;
    private readonly LanNetworkService _lanService;
    private readonly AgentRuntimeState _runtimeState;
    private readonly IOptions<AgentOptions> _options;
    private readonly EmulatorBoosterService? _booster;

    public TelemetryBroadcastWorker(
        TelemetryWebSocketManager wsManager,
        ISystemTelemetrySampler sampler,
        EmulatorDetectionCacheService emulatorCache,
        LanNetworkService lanService,
        AgentRuntimeState runtimeState,
        IOptions<AgentOptions> options,
        EmulatorBoosterService? booster = null)
    {
        _wsManager = wsManager;
        _sampler = sampler;
        _emulatorCache = emulatorCache;
        _lanService = lanService;
        _runtimeState = runtimeState;
        _options = options;
        _booster = booster;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var intervalMs = Math.Clamp(_options.Value.Network.TelemetryPushIntervalMs, 500, 10000);
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(intervalMs));

        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                // Avoid unnecessary polling when no authenticated WebSocket client is connected!
                if (_wsManager.ConnectedClientCount == 0)
                {
                    continue;
                }

                var netStatus = _lanService.GetStatus();
                var opts = _options.Value;
                var status = new AgentStatusResponse(
                    State: _runtimeState.CurrentState,
                    ServiceName: AgentConstants.ServiceName,
                    DisplayName: AgentConstants.DisplayName,
                    ProcessId: _runtimeState.ProcessId,
                    SessionId: _runtimeState.SessionId,
                    IsWindowsService: _runtimeState.IsWindowsService,
                    StartedAt: _runtimeState.StartedAt.ToString("O"),
                    UptimeSeconds: _runtimeState.UptimeSeconds,
                    BindAddress: opts.BindAddress,
                    Port: opts.Port,
                    LanRemoteEnabled: netStatus.LanEnabled,
                    PairingEnabled: netStatus.LanEnabled,
                    LastHeartbeatAt: _runtimeState.LastHeartbeatAt.ToString("O"));

                var system = _sampler.Sample();
                var emulators = await _emulatorCache.GetCatalogAsync(stoppingToken);
                if (_booster?.IsEnabled == true)
                {
                    _booster.ReconcileCatalog(emulators, forceApplyIfEnabled: true);
                }

                var payload = new TelemetrySnapshotPayloadDto(status, system, emulators, netStatus);
                var evt = new TelemetryWsEventDto("telemetry.snapshot", DateTimeOffset.UtcNow.ToString("O"), payload);

                await _wsManager.BroadcastEventAsync(evt, hostOnly: false, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Graceful shutdown
        }
    }
}
