using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Detection;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Emulators.Management;

public sealed class EmulatorDetectionCacheService : IDisposable
{
    private readonly EmulatorDetectionEngine _engine;
    private readonly IOptions<AgentOptions> _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<EmulatorDetectionCacheService> _logger;
    private readonly SemaphoreSlim _gate = new(1, 1);

    private IReadOnlyList<DetectedEmulatorDto> _cachedInstallations = [];
    private IReadOnlyList<string> _cachedWarnings = [];
    private DateTimeOffset _lastScanAtUtc = DateTimeOffset.MinValue;
    private DateTimeOffset _lastManualRefreshAtUtc = DateTimeOffset.MinValue;
    private bool _hasScannedOnce;

    public EmulatorDetectionCacheService(
        EmulatorDetectionEngine engine,
        IOptions<AgentOptions> options,
        ILogger<EmulatorDetectionCacheService> logger,
        TimeProvider? timeProvider = null)
    {
        _engine = engine;
        _options = options;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public async Task<EmulatorCatalogDto> GetCatalogAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var now = _timeProvider.GetUtcNow();
            var ttl = TimeSpan.FromSeconds(Math.Clamp(_options.Value.Emulators.CacheRefreshIntervalSeconds, 5, 3600));
            var isFresh = _hasScannedOnce && (now - _lastScanAtUtc) < ttl;

            if (!isFresh)
            {
                RunScanLocked(now);
                return _engine.AttachLiveProcesses(
                    _cachedInstallations,
                    _cachedWarnings,
                    _lastScanAtUtc,
                    cacheHit: false,
                    refreshInProgress: false);
            }

            return _engine.AttachLiveProcesses(
                _cachedInstallations,
                _cachedWarnings,
                _lastScanAtUtc,
                cacheHit: true,
                refreshInProgress: false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<(EmulatorCatalogDto Catalog, bool CooldownActive)> RefreshManualAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var now = _timeProvider.GetUtcNow();
            var cooldown = TimeSpan.FromSeconds(Math.Clamp(_options.Value.Emulators.ManualRefreshCooldownSeconds, 0, 300));

            if (_hasScannedOnce && cooldown > TimeSpan.Zero && (now - _lastManualRefreshAtUtc) < cooldown)
            {
                var warnings = _cachedWarnings
                    .Concat(["Manual detection refresh cooldown active; returning cached detection snapshot."])
                    .Distinct(StringComparer.Ordinal)
                    .ToList();

                var cached = _engine.AttachLiveProcesses(
                    _cachedInstallations,
                    warnings,
                    _lastScanAtUtc,
                    cacheHit: true,
                    refreshInProgress: false);

                return (cached, true);
            }

            _lastManualRefreshAtUtc = now;
            RunScanLocked(now);

            var refreshed = _engine.AttachLiveProcesses(
                _cachedInstallations,
                _cachedWarnings,
                _lastScanAtUtc,
                cacheHit: false,
                refreshInProgress: false);

            return (refreshed, false);
        }
        finally
        {
            _gate.Release();
        }
    }

    private void RunScanLocked(DateTimeOffset now)
    {
        try
        {
            var (installs, warnings, anyAdapterFailed) = _engine.ScanInstallations(_cachedInstallations);

            // Preserve prior valid detections when a partial failure leaves an adapter empty unexpectedly.
            if (anyAdapterFailed && installs.Count == 0 && _cachedInstallations.Count > 0)
            {
                _cachedWarnings = warnings
                    .Concat(["Preserved last known valid emulator installations after detection failure."])
                    .Distinct(StringComparer.Ordinal)
                    .ToList();
            }
            else
            {
                _cachedInstallations = installs;
                _cachedWarnings = warnings;
            }

            _lastScanAtUtc = now;
            _hasScannedOnce = true;

            _logger.LogInformation(
                "Emulator detection scan completed | Count={Count} | Warnings={WarningCount} | AnyFailure={AnyFailure}",
                _cachedInstallations.Count,
                _cachedWarnings.Count,
                anyAdapterFailed);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Emulator detection scan failed unexpectedly; preserving cached detections.");
            _cachedWarnings = _cachedWarnings
                .Concat([$"Detection refresh failed ({ex.GetType().Name}); preserved previous valid state."])
                .Distinct(StringComparer.Ordinal)
                .ToList();
            if (!_hasScannedOnce)
            {
                _lastScanAtUtc = now;
                _hasScannedOnce = true;
            }
        }
    }

    public void Dispose() => _gate.Dispose();
}
