using System.Text.Json;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Management;

namespace Jiass.Agent.Emulators.Optimization;

/// <summary>
/// Safe OS process-priority booster (AboveNormal / Normal) for verified running emulator executables.
/// Never reads or writes target process memory.
/// </summary>
public sealed class EmulatorBoosterService
{
    private sealed record PersistedBoosterPrefs(bool Enabled, DateTimeOffset UpdatedAtUtc);

    private readonly EmulatorDetectionCacheService _cache;
    private readonly IBoosterProcessTuner _tuner;
    private readonly AgentStoragePaths _storagePaths;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<EmulatorBoosterService> _logger;
    private readonly Lock _sync = new();

    private bool _enabled;
    private DateTimeOffset? _lastAppliedAtUtc;
    private IReadOnlyList<int> _lastBoostedPids = [];

    public EmulatorBoosterService(
        EmulatorDetectionCacheService cache,
        IBoosterProcessTuner tuner,
        AgentStoragePaths storagePaths,
        ILogger<EmulatorBoosterService> logger,
        TimeProvider? timeProvider = null)
    {
        _cache = cache;
        _tuner = tuner;
        _storagePaths = storagePaths;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;
        _enabled = LoadInitialEnabled();
    }

    public bool IsEnabled
    {
        get
        {
            lock (_sync)
            {
                return _enabled;
            }
        }
    }

    public async Task<BoosterStatusDto> GetStatusAsync(CancellationToken cancellationToken)
    {
        var catalog = await _cache.GetCatalogAsync(cancellationToken);
        return ReconcileCatalog(catalog, forceApplyIfEnabled: true);
    }

    public async Task<BoosterStatusDto> SetEnabledAsync(bool enabled, CancellationToken cancellationToken)
    {
        lock (_sync)
        {
            _enabled = enabled;
            SavePersistedPreference(enabled);
        }

        var catalog = await _cache.GetCatalogAsync(cancellationToken);
        var status = ApplyToCatalog(catalog, enabled);

        _logger.LogInformation(
            "Updated Emulator Booster | Enabled={Enabled} | PriorityMode={PriorityMode} | ActiveProcesses={Count}",
            status.Enabled,
            status.PriorityMode,
            status.ActiveEmulatorProcessCount);

        return status;
    }

    public BoosterStatusDto ReconcileCatalog(EmulatorCatalogDto catalog, bool forceApplyIfEnabled = true)
    {
        bool enabledSnapshot;
        lock (_sync)
        {
            enabledSnapshot = _enabled;
        }

        if (!enabledSnapshot || !forceApplyIfEnabled)
        {
            return BuildStatusSnapshot(enabledSnapshot, CountActiveProcesses(catalog));
        }

        return ApplyToCatalog(catalog, enabledSnapshot);
    }

    private BoosterStatusDto ApplyToCatalog(EmulatorCatalogDto catalog, bool enabledSnapshot)
    {
        var boostedPids = new List<int>();
        var totalRunning = 0;

        foreach (var emu in catalog.Emulators)
        {
            foreach (var proc in emu.Processes)
            {
                totalRunning++;
                var targetExe = string.IsNullOrWhiteSpace(proc.ExecutablePath) ? emu.ExecutablePath : proc.ExecutablePath;
                if (_tuner.TrySetProcessPriority(proc.ProcessId, targetExe, enabledSnapshot) && enabledSnapshot)
                {
                    boostedPids.Add(proc.ProcessId);
                }
            }
        }

        var now = _timeProvider.GetUtcNow();
        lock (_sync)
        {
            if (totalRunning > 0 || !enabledSnapshot)
            {
                _lastAppliedAtUtc = now;
            }

            _lastBoostedPids = boostedPids;
            return BuildStatusLocked(enabledSnapshot, totalRunning, boostedPids);
        }
    }

    private BoosterStatusDto BuildStatusSnapshot(bool enabledSnapshot, int totalRunning)
    {
        lock (_sync)
        {
            return BuildStatusLocked(enabledSnapshot, totalRunning, _lastBoostedPids);
        }
    }

    private BoosterStatusDto BuildStatusLocked(bool enabledSnapshot, int totalRunning, IReadOnlyList<int> boostedPids)
    {
        var priorityMode = enabledSnapshot ? "AboveNormal" : "Normal";
        var summary = !enabledSnapshot
            ? "Booster OFF — Running emulators use standard Normal Windows CPU scheduling."
            : totalRunning == 0
                ? "Booster ON — Ready to apply AboveNormal CPU priority automatically when your emulator runs."
                : $"Booster ON — AboveNormal CPU priority & PriorityBoost applied to {boostedPids.Count} running emulator process(es).";

        return new BoosterStatusDto(
            Enabled: enabledSnapshot,
            PriorityMode: priorityMode,
            ActiveEmulatorProcessCount: totalRunning,
            BoostedProcessIds: enabledSnapshot ? boostedPids.ToList() : [],
            LastAppliedAt: _lastAppliedAtUtc?.ToString("O"),
            Summary: summary);
    }

    private static int CountActiveProcesses(EmulatorCatalogDto catalog) =>
        catalog.Emulators.Sum(e => e.Processes.Count);

    private bool LoadInitialEnabled()
    {
        var prefsPath = Path.Combine(_storagePaths.DataDirectory, "booster-settings.json");
        if (!File.Exists(prefsPath))
        {
            return false;
        }

        try
        {
            var json = File.ReadAllText(prefsPath);
            var prefs = JsonSerializer.Deserialize<PersistedBoosterPrefs>(json);
            return prefs?.Enabled ?? false;
        }
        catch (Exception ex) when (ex is IOException or JsonException)
        {
            return false;
        }
    }

    private void SavePersistedPreference(bool enabled)
    {
        try
        {
            Directory.CreateDirectory(_storagePaths.DataDirectory);
            var prefsPath = Path.Combine(_storagePaths.DataDirectory, "booster-settings.json");
            var tempPath = Path.Combine(_storagePaths.DataDirectory, $"booster-settings.{Guid.NewGuid():N}.tmp");
            var json = JsonSerializer.Serialize(new PersistedBoosterPrefs(enabled, _timeProvider.GetUtcNow()));
            File.WriteAllText(tempPath, json);
            File.Move(tempPath, prefsPath, overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.LogWarning(ex, "Unable to persist Booster preference; keeping runtime state.");
        }
    }
}
