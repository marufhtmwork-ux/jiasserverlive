using System.Net;
using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Networking;

public sealed class LanNetworkService : IDisposable
{
    private sealed record PersistedNetworkPrefs(bool LanEnabled, DateTimeOffset UpdatedAtUtc);

    private readonly INetworkInterfaceProvider _nicProvider;
    private readonly DynamicKestrelConfigProvider _kestrelConfig;
    private readonly AgentStoragePaths _storagePaths;
    private readonly IOptions<AgentOptions> _options;
    private readonly ILogger<LanNetworkService> _logger;
    private readonly Lock _sync = new();

    private bool _lanEnabled;
    private IReadOnlyList<NetworkAddressDto> _cachedInterfaces = [];
    private IReadOnlyList<string> _boundAddresses = [AgentConstants.LoopbackBindAddress];
    private DateTimeOffset _lastChangedAtUtc = DateTimeOffset.UtcNow;

    public event EventHandler<NetworkStatusDto>? StatusChanged;

    public LanNetworkService(
        INetworkInterfaceProvider nicProvider,
        DynamicKestrelConfigProvider kestrelConfig,
        AgentStoragePaths storagePaths,
        IOptions<AgentOptions> options,
        ILogger<LanNetworkService> logger)
    {
        _nicProvider = nicProvider;
        _kestrelConfig = kestrelConfig;
        _storagePaths = storagePaths;
        _options = options;
        _logger = logger;

        _lanEnabled = LoadInitialLanEnabled();
        RefreshInternal(logChanges: false);
        _nicProvider.NetworkChanged += OnSystemNetworkChanged;
    }

    public bool IsLanEnabled
    {
        get
        {
            lock (_sync)
            {
                return _lanEnabled;
            }
        }
    }

    public NetworkStatusDto GetStatus()
    {
        lock (_sync)
        {
            return BuildStatusLocked();
        }
    }

    public NetworkStatusDto RefreshInterfaces()
    {
        NetworkStatusDto status;
        var changed = false;
        lock (_sync)
        {
            changed = RefreshInternal(logChanges: true);
            status = BuildStatusLocked();
        }

        if (changed)
        {
            StatusChanged?.Invoke(this, status);
        }

        return status;
    }

    public (bool Success, string? ErrorCode, string? ErrorMessage, NetworkStatusDto Status) SetLanEnabled(bool enabled)
    {
        NetworkStatusDto status;
        lock (_sync)
        {
            RefreshInternal(logChanges: false);

            if (enabled)
            {
                var usableIps = _cachedInterfaces.Where(i => i.IsUsableForLan).Select(i => i.IpAddress).ToList();
                if (usableIps.Count == 0)
                {
                    return (
                        false,
                        Phase5ErrorCodes.NetNoValidInterface,
                        "No usable private IPv4 Wi-Fi or Ethernet interface detected. Keeping loopback-only binding.",
                        BuildStatusLocked());
                }
            }

            _lanEnabled = enabled;
            _lastChangedAtUtc = DateTimeOffset.UtcNow;
            SavePersistedPreference(enabled);
            RefreshInternal(logChanges: true);
            status = BuildStatusLocked();
        }

        StatusChanged?.Invoke(this, status);
        return (true, null, null, status);
    }

    public bool IsIncomingConnectionAllowed(IPAddress? localIp, IPAddress? remoteIp)
    {
        lock (_sync)
        {
            if (!_lanEnabled)
            {
                return (localIp is null || IPAddress.IsLoopback(localIp)) &&
                       (remoteIp is null || IPAddress.IsLoopback(remoteIp));
            }

            var remoteAllowed = remoteIp is null ||
                                IPAddress.IsLoopback(remoteIp) ||
                                LanAddressClassifier.IsPrivateRfc1918IPv4(MapIpv4(remoteIp));

            if (!remoteAllowed)
            {
                return false;
            }

            if (localIp is null || IPAddress.IsLoopback(localIp))
            {
                return true;
            }

            var mappedLocal = MapIpv4(localIp)?.ToString();
            return mappedLocal is not null &&
                   _boundAddresses.Contains(mappedLocal, StringComparer.OrdinalIgnoreCase);
        }
    }

    public IReadOnlyList<string> GetActiveAllowedHosts()
    {
        lock (_sync)
        {
            var hosts = new List<string> { "127.0.0.1", "localhost", "::1", "[::1]" };
            if (_lanEnabled)
            {
                foreach (var addr in _boundAddresses)
                {
                    if (!string.Equals(addr, "127.0.0.1", StringComparison.Ordinal))
                    {
                        hosts.Add(addr);
                    }
                }
            }

            return hosts;
        }
    }

    private void OnSystemNetworkChanged(object? sender, EventArgs e)
    {
        var updated = RefreshInterfaces();
        _logger.LogInformation(
            "Network interfaces revalidated | LanEnabled={LanEnabled} | BoundCount={Count}",
            updated.LanEnabled,
            updated.BoundAddresses.Count);
    }

    private bool RefreshInternal(bool logChanges)
    {
        var port = _options.Value.Port;
        var observed = _nicProvider.GetInterfaces();
        _cachedInterfaces = LanAddressClassifier.ClassifyInterfaces(observed, port);

        var nextBound = new List<string> { AgentConstants.LoopbackBindAddress };
        if (_lanEnabled)
        {
            foreach (var iface in _cachedInterfaces.Where(i => i.IsUsableForLan))
            {
                if (!nextBound.Contains(iface.IpAddress, StringComparer.OrdinalIgnoreCase))
                {
                    nextBound.Add(iface.IpAddress);
                }
            }
        }

        var changed = !_boundAddresses.SequenceEqual(nextBound, StringComparer.OrdinalIgnoreCase);
        _boundAddresses = nextBound;
        _kestrelConfig.UpdateBoundUrls(_boundAddresses, port);

        if (changed && logChanges)
        {
            _lastChangedAtUtc = DateTimeOffset.UtcNow;
            _logger.LogInformation(
                "Updated Agent network binding | BindMode={BindMode} | Port={Port} | BoundAddresses={Addresses}",
                _lanEnabled ? "lan_private_interfaces" : "loopback_only",
                port,
                string.Join(", ", _boundAddresses));
        }

        return changed;
    }

    private NetworkStatusDto BuildStatusLocked() =>
        new(
            LanEnabled: _lanEnabled,
            BindMode: _lanEnabled ? "lan_private_interfaces" : "loopback_only",
            Port: _options.Value.Port,
            BoundAddresses: _boundAddresses.ToList(),
            Interfaces: _cachedInterfaces.ToList(),
            HttpsEnabled: false,
            LastChangedAt: _lastChangedAtUtc.ToString("O"));

    private bool LoadInitialLanEnabled()
    {
        var prefsPath = Path.Combine(_storagePaths.DataDirectory, "network-settings.json");
        if (File.Exists(prefsPath))
        {
            try
            {
                var json = File.ReadAllText(prefsPath);
                var prefs = JsonSerializer.Deserialize<PersistedNetworkPrefs>(json);
                if (prefs is not null)
                {
                    return prefs.LanEnabled;
                }
            }
            catch (Exception ex) when (ex is IOException or JsonException)
            {
                // Safe fail-closed fallback to default loopback-only mode.
            }
        }

        return _options.Value.Network.LanEnabled;
    }

    private void SavePersistedPreference(bool enabled)
    {
        try
        {
            Directory.CreateDirectory(_storagePaths.DataDirectory);
            var prefsPath = Path.Combine(_storagePaths.DataDirectory, "network-settings.json");
            var tempPath = Path.Combine(_storagePaths.DataDirectory, $"network-settings.{Guid.NewGuid():N}.tmp");
            var json = JsonSerializer.Serialize(new PersistedNetworkPrefs(enabled, DateTimeOffset.UtcNow));
            File.WriteAllText(tempPath, json);
            File.Move(tempPath, prefsPath, overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.LogWarning(ex, "Unable to persist LAN preference change; keeping runtime state.");
        }
    }

    private static IPAddress? MapIpv4(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6)
        {
            return ip.MapToIPv4();
        }

        return ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork ? ip : null;
    }

    public void Dispose()
    {
        _nicProvider.NetworkChanged -= OnSystemNetworkChanged;
    }
}
