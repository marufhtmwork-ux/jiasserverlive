using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Services;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Emulators.Detection;

public sealed class EmulatorDetectionEngine
{
    private readonly IEnumerable<IEmulatorDetectionAdapter> _adapters;
    private readonly IProcessInspector _processInspector;
    private readonly IFileSystemReader _fileSystem;
    private readonly AgentRuntimeState _runtimeState;
    private readonly IOptions<AgentOptions> _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<EmulatorDetectionEngine> _logger;

    public EmulatorDetectionEngine(
        IEnumerable<IEmulatorDetectionAdapter> adapters,
        IProcessInspector processInspector,
        IFileSystemReader fileSystem,
        AgentRuntimeState runtimeState,
        IOptions<AgentOptions> options,
        ILogger<EmulatorDetectionEngine> logger,
        TimeProvider? timeProvider = null)
    {
        _adapters = adapters;
        _processInspector = processInspector;
        _fileSystem = fileSystem;
        _runtimeState = runtimeState;
        _options = options;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public (IReadOnlyList<DetectedEmulatorDto> Installations, IReadOnlyList<string> Warnings, bool AnyAdapterFailed) ScanInstallations(
        IReadOnlyList<DetectedEmulatorDto>? previousInstallations = null)
    {
        var now = _timeProvider.GetUtcNow();
        var resultsByPath = new Dictionary<string, DetectedEmulatorDto>(StringComparer.OrdinalIgnoreCase);
        var warnings = new List<string>();
        var anyAdapterFailed = false;

        foreach (var adapter in _adapters)
        {
            try
            {
                var batch = adapter.DetectInstallations(now);
                warnings.AddRange(batch.Warnings);

                foreach (var install in batch.Installations)
                {
                    if (resultsByPath.TryGetValue(install.InstallPath, out var existing))
                    {
                        if (install.ConfidenceScore > existing.ConfidenceScore)
                        {
                            resultsByPath[install.InstallPath] = install;
                        }
                    }
                    else
                    {
                        resultsByPath[install.InstallPath] = install;
                    }
                }
            }
            catch (Exception ex)
            {
                anyAdapterFailed = true;
                warnings.Add($"Adapter '{adapter.ProductType}' encountered partial failure ({ex.GetType().Name}).");
                _logger.LogWarning(
                    ex,
                    "Emulator detection adapter '{ProductType}' failed; preserving prior valid records for this adapter.",
                    adapter.ProductType);

                if (previousInstallations is not null)
                {
                    foreach (var prev in previousInstallations.Where(p =>
                                 string.Equals(p.ProductType, adapter.ProductType, StringComparison.OrdinalIgnoreCase)))
                    {
                        resultsByPath[prev.InstallPath] = prev;
                    }
                }
            }
        }

        return (
            resultsByPath.Values.OrderBy(i => i.ProductType, StringComparer.Ordinal).ThenBy(i => i.InstallPath, StringComparer.OrdinalIgnoreCase).ToList(),
            warnings.Distinct(StringComparer.Ordinal).ToList(),
            anyAdapterFailed);
    }

    public EmulatorCatalogDto AttachLiveProcesses(
        IReadOnlyList<DetectedEmulatorDto> baseInstallations,
        IReadOnlyList<string> scanWarnings,
        DateTimeOffset lastDetectedAt,
        bool cacheHit,
        bool refreshInProgress)
    {
        var processSnapshot = _processInspector.InspectProcessesByName("HD-Player");
        var allWarnings = scanWarnings
            .Concat(processSnapshot.Warnings)
            .Distinct(StringComparer.Ordinal)
            .ToList();

        var isSessionZero = _runtimeState.IsWindowsService || _runtimeState.SessionId == 0;
        var authEnabled = _options.Value.Emulators.EnableAuthenticatedProcessControl;

        var matchedByEmulatorId = new Dictionary<string, List<EmulatorProcessDto>>(StringComparer.Ordinal);
        var unmatchedProcesses = new List<EmulatorProcessDto>();

        foreach (var proc in processSnapshot.Processes)
        {
            var normalizedProcExe = _fileSystem.TryNormalizeFullPath(proc.ExecutablePath);
            DetectedEmulatorDto? matchedInstall = null;

            if (normalizedProcExe is not null)
            {
                matchedInstall = baseInstallations.FirstOrDefault(install =>
                    install.DetectionStatus is EmulatorDetectionStatuses.Detected or EmulatorDetectionStatuses.Running or EmulatorDetectionStatuses.Stopped &&
                    string.Equals(
                        _fileSystem.TryNormalizeFullPath(install.ExecutablePath),
                        normalizedProcExe,
                        StringComparison.OrdinalIgnoreCase));
            }

            if (matchedInstall is not null)
            {
                var dto = new EmulatorProcessDto(
                    ProcessId: proc.ProcessId,
                    ProcessName: proc.ProcessName,
                    ExecutablePath: normalizedProcExe!,
                    StartTime: proc.StartTimeUtc?.ToString("O"),
                    SessionId: proc.SessionId,
                    HasMainWindow: proc.HasMainWindow,
                    IsResponding: proc.IsResponding,
                    EmulatorId: matchedInstall.EmulatorId,
                    ProductType: matchedInstall.ProductType,
                    ClassificationReason: $"Executable path verified against {matchedInstall.DisplayName} installation.");

                if (!matchedByEmulatorId.TryGetValue(matchedInstall.EmulatorId, out var list))
                {
                    list = [];
                    matchedByEmulatorId[matchedInstall.EmulatorId] = list;
                }

                list.Add(dto);
            }
            else
            {
                var reason = proc.AccessDenied || normalizedProcExe is null
                    ? "HD-Player.exe executable path could not be verified (access denied or exited); never auto-classified by name alone."
                    : "HD-Player.exe path does not match any verified BlueStacks or MSI App Player installation.";

                unmatchedProcesses.Add(new EmulatorProcessDto(
                    ProcessId: proc.ProcessId,
                    ProcessName: proc.ProcessName,
                    ExecutablePath: normalizedProcExe ?? string.Empty,
                    StartTime: proc.StartTimeUtc?.ToString("O"),
                    SessionId: proc.SessionId,
                    HasMainWindow: proc.HasMainWindow,
                    IsResponding: proc.IsResponding,
                    EmulatorId: null,
                    ProductType: EmulatorProductTypes.Unknown,
                    ClassificationReason: reason));
            }
        }

        var enriched = new List<DetectedEmulatorDto>(baseInstallations.Count);
        foreach (var install in baseInstallations)
        {
            matchedByEmulatorId.TryGetValue(install.EmulatorId, out var matchedProcs);
            matchedProcs ??= [];

            var orderedProcs = matchedProcs.OrderBy(p => p.ProcessId).ToList();
            var primaryProc = orderedProcs.FirstOrDefault();

            var finalDetectionStatus = install.DetectionStatus switch
            {
                EmulatorDetectionStatuses.Detected when orderedProcs.Count > 0 => EmulatorDetectionStatuses.Running,
                EmulatorDetectionStatuses.Detected => EmulatorDetectionStatuses.Stopped,
                _ => install.DetectionStatus
            };

            var runningStatus = install.DetectionStatus switch
            {
                EmulatorDetectionStatuses.AccessDenied or EmulatorDetectionStatuses.Unknown => "unknown",
                _ when orderedProcs.Count > 0 => "running",
                _ => "stopped"
            };

            var capabilities = EvaluateCapabilities(install, finalDetectionStatus, isSessionZero, authEnabled);

            enriched.Add(install with
            {
                DetectionStatus = finalDetectionStatus,
                RunningStatus = runningStatus,
                ProcessId = primaryProc?.ProcessId,
                ProcessStartTime = primaryProc?.StartTime,
                Capabilities = capabilities,
                Processes = orderedProcs
            });
        }

        return new EmulatorCatalogDto(
            Emulators: enriched,
            UnmatchedProcesses: unmatchedProcesses,
            CacheHit: cacheHit,
            RefreshInProgress: refreshInProgress,
            PartialFailures: allWarnings,
            LastDetectedAt: lastDetectedAt.ToString("O"));
    }

    private static DetectedEmulatorCapabilitiesDto EvaluateCapabilities(
        DetectedEmulatorDto install,
        string finalStatus,
        bool isSessionZero,
        bool authEnabled)
    {
        if (finalStatus is EmulatorDetectionStatuses.Unknown or EmulatorDetectionStatuses.AccessDenied or EmulatorDetectionStatuses.UnsupportedVersion)
        {
            var msg = $"Process control disabled when detection status is '{finalStatus}'.";
            return new DetectedEmulatorCapabilitiesDto(false, false, false, msg, msg, msg);
        }

        if (!authEnabled)
        {
            const string authMsg = "Process-changing endpoints require Phase 5 local pairing/authentication.";
            var sessionOrAuth = isSessionZero
                ? "Requires Phase 5 authentication and interactive user-session helper (blocked in Windows Session 0)."
                : authMsg;
            return new DetectedEmulatorCapabilitiesDto(false, false, false, sessionOrAuth, authMsg, sessionOrAuth);
        }

        if (isSessionZero)
        {
            const string sessionMsg =
                "Interactive emulator launch/restart from Windows Session 0 requires the dedicated per-user session helper (Phase 5/7).";
            return new DetectedEmulatorCapabilitiesDto(
                SupportsStart: false,
                SupportsGracefulShutdown: false,
                SupportsRestart: false,
                StartBlockedReason: sessionMsg,
                ShutdownBlockedReason: "Cross-session WM_CLOSE window messaging is unavailable from Session 0.",
                RestartBlockedReason: sessionMsg);
        }

        return new DetectedEmulatorCapabilitiesDto(
            SupportsStart: true,
            SupportsGracefulShutdown: true,
            SupportsRestart: true,
            StartBlockedReason: null,
            ShutdownBlockedReason: null,
            RestartBlockedReason: null);
    }
}
