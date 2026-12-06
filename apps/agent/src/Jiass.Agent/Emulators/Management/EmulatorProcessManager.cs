using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Security;
using Jiass.Agent.Services;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Emulators.Management;

public sealed record ProcessAuthorizationResult(
    bool IsAuthorized,
    int StatusCode,
    string ErrorCode,
    string Reason);

public interface ILocalRequestAuthorizer
{
    ProcessAuthorizationResult AuthorizeProcessOperation(HttpContext httpContext, string emulatorId, string operation);
}

/// <summary>
/// Phase 5 session-aware process authorizer:
/// Requires an authenticated Host PC session + constant-time X-CSRF-Token.
/// Blocks unauthenticated calls, rejects remote LAN clients until Session 0 helper is verified,
/// and preserves Windows Session 0 restrictions.
/// </summary>
public sealed class Phase5SessionProcessAuthorizer(AgentSessionStore sessionStore) : ILocalRequestAuthorizer
{
    public ProcessAuthorizationResult AuthorizeProcessOperation(
        HttpContext httpContext,
        string emulatorId,
        string operation)
    {
        var session = sessionStore.ResolveFromHttpContext(httpContext);
        if (session is null)
        {
            return new ProcessAuthorizationResult(
                IsAuthorized: false,
                StatusCode: StatusCodes.Status401Unauthorized,
                ErrorCode: ApiErrorCodes.AuthUnauthorized,
                Reason: "Authentication required to manage emulator processes.");
        }

        if (!sessionStore.ValidateCsrfHeader(httpContext, session))
        {
            return new ProcessAuthorizationResult(
                IsAuthorized: false,
                StatusCode: StatusCodes.Status403Forbidden,
                ErrorCode: ApiErrorCodes.AuthCsrfBlocked,
                Reason: "Missing or invalid X-CSRF-Token for process operation.");
        }

        if (!session.CanControlProcesses || !string.Equals(session.ClientType, "host", StringComparison.Ordinal))
        {
            return new ProcessAuthorizationResult(
                IsAuthorized: false,
                StatusCode: StatusCodes.Status403Forbidden,
                ErrorCode: ApiErrorCodes.AuthForbidden,
                Reason:
                $"Remote LAN clients cannot execute '{operation}' for '{emulatorId}' until the interactive user-session helper architecture is implemented.");
        }

        return new ProcessAuthorizationResult(true, StatusCodes.Status200OK, string.Empty, "Authorized Host PC session.");
    }
}

public sealed record ProcessManagementCommandOutcome(
    int HttpStatusCode,
    string? ErrorCode,
    EmulatorProcessOperationResultDto Result);

public sealed class EmulatorProcessManager
{
    private readonly EmulatorDetectionCacheService _cache;
    private readonly IFileSystemReader _fileSystem;
    private readonly IExecutableMetadataReader _metadataReader;
    private readonly IProcessController _processController;
    private readonly AgentRuntimeState _runtimeState;
    private readonly IOptions<AgentOptions> _options;
    private readonly ILogger<EmulatorProcessManager> _logger;

    public EmulatorProcessManager(
        EmulatorDetectionCacheService cache,
        IFileSystemReader fileSystem,
        IExecutableMetadataReader metadataReader,
        IProcessController processController,
        AgentRuntimeState runtimeState,
        IOptions<AgentOptions> options,
        ILogger<EmulatorProcessManager> logger)
    {
        _cache = cache;
        _fileSystem = fileSystem;
        _metadataReader = metadataReader;
        _processController = processController;
        _runtimeState = runtimeState;
        _options = options;
        _logger = logger;
    }

    public async Task<ProcessManagementCommandOutcome> StartAsync(
        string emulatorId,
        CancellationToken cancellationToken)
    {
        var (validationError, install) = await ValidateTargetAsync(emulatorId, "start", cancellationToken);
        if (validationError is not null || install is null)
        {
            return validationError!;
        }

        if (IsSessionZeroRestricted())
        {
            return Unsupported(
                emulatorId,
                "start",
                "session0_blocked",
                "Cannot launch interactive GUI emulator processes from Windows Session 0. A dedicated per-user session helper architecture (Phase 5/7) is required.");
        }

        if (install.Processes.Count > 0)
        {
            return new ProcessManagementCommandOutcome(
                StatusCodes.Status409Conflict,
                "EMU_ALREADY_RUNNING",
                new EmulatorProcessOperationResultDto(
                    emulatorId,
                    "start",
                    Executed: false,
                    Outcome: "already_running",
                    Message: $"{install.DisplayName} already has an active HD-Player.exe process (PID {install.Processes[0].ProcessId}).",
                    AffectedProcessIds: install.Processes.Select(p => p.ProcessId).ToArray(),
                    Timestamp: DateTimeOffset.UtcNow.ToString("O")));
        }

        var launch = _processController.StartValidatedExecutable(install.ExecutablePath, install.InstallPath);
        if (!launch.Started || launch.ProcessId is null)
        {
            _logger.LogWarning(
                "Emulator start failed | EmulatorId={EmulatorId} | Path={SanitizedPath} | Reason={Reason}",
                emulatorId,
                EmulatorDetectionHelpers.SanitizePathForLog(install.ExecutablePath),
                launch.ErrorMessage ?? "Unknown");

            return OperationFailed(
                emulatorId,
                "start",
                "launch_failed",
                $"Failed to start {install.DisplayName}: {launch.ErrorMessage ?? "Unknown launch error."}");
        }

        _logger.LogInformation(
            "Started verified emulator | EmulatorId={EmulatorId} | Product={ProductType} | PID={Pid} | Path={SanitizedPath}",
            emulatorId,
            install.ProductType,
            launch.ProcessId.Value,
            EmulatorDetectionHelpers.SanitizePathForLog(install.ExecutablePath));

        return new ProcessManagementCommandOutcome(
            StatusCodes.Status200OK,
            null,
            new EmulatorProcessOperationResultDto(
                emulatorId,
                "start",
                Executed: true,
                Outcome: "started",
                Message: $"Started {install.DisplayName} (PID {launch.ProcessId.Value}).",
                AffectedProcessIds: [launch.ProcessId.Value],
                Timestamp: DateTimeOffset.UtcNow.ToString("O")));
    }

    public async Task<ProcessManagementCommandOutcome> ShutdownAsync(
        string emulatorId,
        CancellationToken cancellationToken)
    {
        var (validationError, install) = await ValidateTargetAsync(emulatorId, "shutdown", cancellationToken);
        if (validationError is not null || install is null)
        {
            return validationError!;
        }

        if (IsSessionZeroRestricted())
        {
            return Unsupported(
                emulatorId,
                "shutdown",
                "session0_blocked",
                "Graceful window close (WM_CLOSE) is not supported across Windows Session 0 isolation; force-kill is disabled by default.");
        }

        if (install.Processes.Count == 0)
        {
            return new ProcessManagementCommandOutcome(
                StatusCodes.Status200OK,
                null,
                new EmulatorProcessOperationResultDto(
                    emulatorId,
                    "shutdown",
                    Executed: false,
                    Outcome: "already_stopped",
                    Message: $"{install.DisplayName} has no running HD-Player.exe processes.",
                    AffectedProcessIds: [],
                    Timestamp: DateTimeOffset.UtcNow.ToString("O")));
        }

        var timeout = TimeSpan.FromSeconds(Math.Clamp(_options.Value.Emulators.GracefulShutdownTimeoutSeconds, 2, 60));
        var exitedPids = new List<int>();
        var failures = new List<string>();

        foreach (var proc in install.Processes)
        {
            var result = await _processController.RequestGracefulShutdownAsync(
                proc.ProcessId,
                install.ExecutablePath,
                timeout,
                cancellationToken);

            if (result.ExitedCleanly)
            {
                exitedPids.Add(proc.ProcessId);
            }
            else
            {
                failures.Add($"PID {proc.ProcessId}: {result.ErrorMessage ?? "Did not exit gracefully."}");
            }
        }

        if (failures.Count > 0)
        {
            _logger.LogWarning(
                "Graceful shutdown incomplete | EmulatorId={EmulatorId} | Exited={ExitedCount} | Failures={FailureCount}",
                emulatorId,
                exitedPids.Count,
                failures.Count);

            return OperationFailed(
                emulatorId,
                "shutdown",
                "graceful_shutdown_incomplete",
                string.Join(" ", failures));
        }

        _logger.LogInformation(
            "Graceful shutdown completed | EmulatorId={EmulatorId} | Pids={Pids}",
            emulatorId,
            string.Join(",", exitedPids));

        return new ProcessManagementCommandOutcome(
            StatusCodes.Status200OK,
            null,
            new EmulatorProcessOperationResultDto(
                emulatorId,
                "shutdown",
                Executed: true,
                Outcome: "shutdown_completed",
                Message: $"Gracefully shut down {exitedPids.Count} process(es) for {install.DisplayName}.",
                AffectedProcessIds: exitedPids,
                Timestamp: DateTimeOffset.UtcNow.ToString("O")));
    }

    public async Task<ProcessManagementCommandOutcome> RestartAsync(
        string emulatorId,
        CancellationToken cancellationToken)
    {
        var (validationError, install) = await ValidateTargetAsync(emulatorId, "restart", cancellationToken);
        if (validationError is not null || install is null)
        {
            return validationError!;
        }

        if (IsSessionZeroRestricted())
        {
            return Unsupported(
                emulatorId,
                "restart",
                "session0_blocked",
                "Cannot restart interactive GUI emulator processes from Windows Session 0 without a per-user interactive session helper.");
        }

        var stoppedPids = new List<int>();
        if (install.Processes.Count > 0)
        {
            var shutdownOutcome = await ShutdownAsync(emulatorId, cancellationToken);
            if (shutdownOutcome.HttpStatusCode != StatusCodes.Status200OK)
            {
                return new ProcessManagementCommandOutcome(
                    shutdownOutcome.HttpStatusCode,
                    shutdownOutcome.ErrorCode,
                    shutdownOutcome.Result with
                    {
                        Operation = "restart",
                        Message = $"Restart aborted because graceful shutdown did not succeed: {shutdownOutcome.Result.Message}"
                    });
            }

            stoppedPids.AddRange(shutdownOutcome.Result.AffectedProcessIds);
        }

        var launch = _processController.StartValidatedExecutable(install.ExecutablePath, install.InstallPath);
        if (!launch.Started || launch.ProcessId is null)
        {
            return OperationFailed(
                emulatorId,
                "restart",
                "relaunch_failed",
                $"Stopped existing process(es), but failed to relaunch {install.DisplayName}: {launch.ErrorMessage ?? "Unknown error."}");
        }

        var affected = stoppedPids.Append(launch.ProcessId.Value).Distinct().ToArray();
        _logger.LogInformation(
            "Restarted verified emulator | EmulatorId={EmulatorId} | NewPid={Pid}",
            emulatorId,
            launch.ProcessId.Value);

        return new ProcessManagementCommandOutcome(
            StatusCodes.Status200OK,
            null,
            new EmulatorProcessOperationResultDto(
                emulatorId,
                "restart",
                Executed: true,
                Outcome: "restarted",
                Message: $"Restarted {install.DisplayName} cleanly (new PID {launch.ProcessId.Value}).",
                AffectedProcessIds: affected,
                Timestamp: DateTimeOffset.UtcNow.ToString("O")));
    }

    private async Task<(ProcessManagementCommandOutcome? Error, DetectedEmulatorDto? Install)> ValidateTargetAsync(
        string emulatorId,
        string operation,
        CancellationToken cancellationToken)
    {
        if (!EmulatorDetectionHelpers.IsValidEmulatorId(emulatorId))
        {
            return (Invalid(emulatorId, operation, StatusCodes.Status400BadRequest, ApiErrorCodes.ValidationError, "Invalid emulator identifier format."), null);
        }

        var catalog = await _cache.GetCatalogAsync(cancellationToken);
        var install = catalog.Emulators.FirstOrDefault(e =>
            string.Equals(e.EmulatorId, emulatorId, StringComparison.Ordinal));

        if (install is null)
        {
            return (Invalid(emulatorId, operation, StatusCodes.Status404NotFound, ApiErrorCodes.EmuNotFound, $"Emulator '{emulatorId}' was not found."), null);
        }

        if (install.DetectionStatus is EmulatorDetectionStatuses.AccessDenied)
        {
            return (Invalid(emulatorId, operation, StatusCodes.Status403Forbidden, ApiErrorCodes.EmuAccessDenied, "Access denied verifying emulator installation."), null);
        }

        if (install.DetectionStatus is EmulatorDetectionStatuses.UnsupportedVersion or EmulatorDetectionStatuses.Unknown ||
            !string.Equals(install.Confidence, "high", StringComparison.OrdinalIgnoreCase))
        {
            return (Unsupported(
                emulatorId,
                operation,
                "unverified_or_unsupported",
                $"Process operations are blocked because detection status is '{install.DetectionStatus}' with confidence '{install.Confidence}'."), null);
        }

        var normalizedExe = _fileSystem.TryNormalizeFullPath(install.ExecutablePath);
        var normalizedRoot = _fileSystem.TryNormalizeFullPath(install.InstallPath);

        if (normalizedExe is null ||
            normalizedRoot is null ||
            !_fileSystem.IsPathUnderRoot(normalizedExe, normalizedRoot) ||
            !string.Equals(Path.GetFileName(normalizedExe), "HD-Player.exe", StringComparison.OrdinalIgnoreCase) ||
            !_fileSystem.FileExists(normalizedExe))
        {
            return (Invalid(
                emulatorId,
                operation,
                StatusCodes.Status422UnprocessableEntity,
                ApiErrorCodes.EmuOperationFailed,
                "Validated executable path failed canonical integrity checks."), null);
        }

        var meta = _metadataReader.ReadMetadata(normalizedExe);
        if (!meta.Exists || meta.AccessDenied)
        {
            return (Invalid(
                emulatorId,
                operation,
                StatusCodes.Status422UnprocessableEntity,
                ApiErrorCodes.EmuOperationFailed,
                "Target executable metadata could not be re-verified prior to operation."), null);
        }

        return (null, install);
    }

    private bool IsSessionZeroRestricted() =>
        _runtimeState.IsWindowsService || _runtimeState.SessionId == 0;

    private static ProcessManagementCommandOutcome Unsupported(
        string emulatorId,
        string operation,
        string outcome,
        string message) =>
        new(
            StatusCodes.Status501NotImplemented,
            ApiErrorCodes.EmuUnsupportedOperation,
            new EmulatorProcessOperationResultDto(
                emulatorId,
                operation,
                Executed: false,
                Outcome: outcome,
                Message: message,
                AffectedProcessIds: [],
                Timestamp: DateTimeOffset.UtcNow.ToString("O")));

    private static ProcessManagementCommandOutcome OperationFailed(
        string emulatorId,
        string operation,
        string outcome,
        string message) =>
        new(
            StatusCodes.Status422UnprocessableEntity,
            ApiErrorCodes.EmuOperationFailed,
            new EmulatorProcessOperationResultDto(
                emulatorId,
                operation,
                Executed: false,
                Outcome: outcome,
                Message: message,
                AffectedProcessIds: [],
                Timestamp: DateTimeOffset.UtcNow.ToString("O")));

    private static ProcessManagementCommandOutcome Invalid(
        string emulatorId,
        string operation,
        int statusCode,
        string errorCode,
        string message) =>
        new(
            statusCode,
            errorCode,
            new EmulatorProcessOperationResultDto(
                emulatorId,
                operation,
                Executed: false,
                Outcome: "rejected",
                Message: message,
                AffectedProcessIds: [],
                Timestamp: DateTimeOffset.UtcNow.ToString("O")));
}
