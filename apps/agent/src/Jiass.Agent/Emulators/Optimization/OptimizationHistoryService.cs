using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Emulators.Optimization;

public sealed class OptimizationHistoryService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private readonly string _historyFilePath;
    private readonly IOptions<AgentOptions> _options;
    private readonly Lock _sync = new();
    private readonly List<OptimizationHistoryItemDto> _items = [];

    public OptimizationHistoryService(AgentStoragePaths paths, IOptions<AgentOptions> options)
    {
        _historyFilePath = Path.Combine(paths.DataDirectory, "optimization-history.json");
        _options = options;
        Load();
    }

    public void Record(OptimizationHistoryItemDto item)
    {
        var maxEntries = Math.Clamp(_options.Value.Optimization.MaxHistoryEntries, 10, 500);
        lock (_sync)
        {
            _items.Insert(0, item);
            if (_items.Count > maxEntries)
            {
                _items.RemoveRange(maxEntries, _items.Count - maxEntries);
            }
            PersistLocked();
        }
    }

    public IReadOnlyList<OptimizationHistoryItemDto> GetRecent(int take = 25)
    {
        lock (_sync)
        {
            return _items.Take(Math.Clamp(take, 1, 200)).ToList();
        }
    }

    private void Load()
    {
        if (!File.Exists(_historyFilePath))
        {
            return;
        }

        try
        {
            var list = JsonSerializer.Deserialize<List<OptimizationHistoryItemDto>>(
                File.ReadAllText(_historyFilePath),
                JsonOptions);
            if (list is not null)
            {
                lock (_sync)
                {
                    _items.AddRange(list);
                }
            }
        }
        catch (Exception ex) when (ex is IOException or JsonException)
        {
            // Ignore corrupt history file safely.
        }
    }

    private void PersistLocked()
    {
        try
        {
            var dir = Path.GetDirectoryName(_historyFilePath);
            if (!string.IsNullOrWhiteSpace(dir))
            {
                Directory.CreateDirectory(dir);
            }

            var tmp = $"{_historyFilePath}.{Guid.NewGuid():N}.tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(_items, JsonOptions));
            File.Move(tmp, _historyFilePath, overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Best-effort non-fatal persistence
        }
    }
}
