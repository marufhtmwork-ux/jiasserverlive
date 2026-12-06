using Microsoft.Extensions.Primitives;

namespace Jiass.Agent.Networking;

/// <summary>
/// Dynamic in-memory configuration source backing Kestrel's Endpoints configuration
/// so the Agent can bind 127.0.0.1 only by default and dynamically attach/detach
/// validated private IPv4 addresses (never 0.0.0.0) without restarting the service.
/// </summary>
public sealed class DynamicKestrelConfigProvider : IConfigurationProvider, IConfigurationSource
{
    private readonly Lock _sync = new();
    private Dictionary<string, string?> _data = new(StringComparer.OrdinalIgnoreCase);
    private ConfigurationReloadToken _reloadToken = new();

    public IConfigurationProvider Build(IConfigurationBuilder builder) => this;

    public void UpdateBoundUrls(IReadOnlyList<string> addresses, int port)
    {
        var next = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase)
        {
            ["Endpoints:Loopback:Url"] = $"http://127.0.0.1:{port}"
        };

        var lanIdx = 0;
        foreach (var addr in addresses)
        {
            if (string.Equals(addr, "127.0.0.1", StringComparison.Ordinal))
            {
                continue;
            }

            next[$"Endpoints:Lan_{lanIdx}:Url"] = $"http://{addr}:{port}";
            lanIdx++;
        }

        ConfigurationReloadToken prevToken;
        lock (_sync)
        {
            _data = next;
            prevToken = Interlocked.Exchange(ref _reloadToken, new ConfigurationReloadToken());
        }

        prevToken.OnReload();
    }

    public bool TryGet(string key, out string? value)
    {
        lock (_sync)
        {
            return _data.TryGetValue(key, out value);
        }
    }

    public void Set(string key, string? value)
    {
        lock (_sync)
        {
            _data[key] = value;
        }
    }

    public IChangeToken GetReloadToken()
    {
        lock (_sync)
        {
            return _reloadToken;
        }
    }

    public void Load()
    {
    }

    public IEnumerable<string> GetChildKeys(IEnumerable<string> earlierKeys, string? parentPath)
    {
        var prefix = parentPath is null ? string.Empty : parentPath + ConfigurationPath.KeyDelimiter;
        List<string> keys;
        lock (_sync)
        {
            keys = _data.Keys
                .Where(k => k.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                .Select(k => Segment(k, prefix.Length))
                .ToList();
        }

        return keys.Concat(earlierKeys).OrderBy(k => k, StringComparer.OrdinalIgnoreCase);
    }

    private static string Segment(string key, int prefixLength)
    {
        var idx = key.IndexOf(ConfigurationPath.KeyDelimiter, prefixLength, StringComparison.OrdinalIgnoreCase);
        return idx < 0 ? key[prefixLength..] : key[prefixLength..idx];
    }
}
