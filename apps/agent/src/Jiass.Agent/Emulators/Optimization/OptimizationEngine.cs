using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Configuration;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Emulators.Management;
using Jiass.Agent.Security;
using Jiass.Agent.Services;

namespace Jiass.Agent.Emulators.Optimization;

public interface IOptimizationEngine
{
    Task<(bool Found, EmulatorConfigurationDocumentDto? Config)> ReadConfigurationAsync(
        string emulatorId,
        CancellationToken cancellationToken);

    Task<OptimizationPreviewDto> PreviewAsync(
        OptimizationPreviewRequestDto request,
        CancellationToken cancellationToken);

    Task<(int StatusCode, OptimizationApplyResultDto Result)> ApplyAsync(
        OptimizationApplyRequestDto request,
        CancellationToken cancellationToken);

    Task<(int StatusCode, OptimizationApplyResultDto Result)> RollbackLastAsync(
        string emulatorId,
        CancellationToken cancellationToken);
}

public sealed class SystemOptimizationService(
    ISystemTelemetrySampler telemetrySampler,
    ISystemInfoProvider systemInfoProvider,
    OptimizationHistoryService historyService)
{
    public SystemOptimizationStatusDto GetSystemReadinessStatus()
    {
        var sample = telemetrySampler.Sample();
        var info = systemInfoProvider.GetSystemInfo();
        var recommendations = new List<SystemRecommendationDto>();

        if (sample.MemoryLoadPercent >= 85 || sample.RamAvailableMb < 3072)
        {
            recommendations.Add(new SystemRecommendationDto(
                Id: "rec_high_memory",
                Severity: "warning",
                Title: "High Host Memory Pressure",
                Detail: $"Only {sample.RamAvailableMb} MB RAM is currently available ({sample.MemoryLoadPercent}% memory load).",
                SuggestedUserAction: "Close unused browser tabs or heavy background applications, or choose Balanced / Low Resource Mode before launching emulators."));
        }
        else if (sample.MemoryLoadPercent >= 70)
        {
            recommendations.Add(new SystemRecommendationDto(
                Id: "rec_moderate_memory",
                Severity: "info",
                Title: "Moderate Memory Utilization",
                Detail: $"{sample.RamAvailableMb} MB free out of {sample.RamTotalMb} MB total physical RAM.",
                SuggestedUserAction: "Ensure allocated emulator RAM does not exceed available headroom when running multiple apps."));
        }

        if (sample.CpuPercent >= 75)
        {
            recommendations.Add(new SystemRecommendationDto(
                Id: "rec_cpu_pressure",
                Severity: "warning",
                Title: "Elevated Host CPU Usage",
                Detail: $"Host CPU load is currently {sample.CpuPercent}% across {info.LogicalProcessorCount} logical cores.",
                SuggestedUserAction: "Check background downloads, game launchers, or video encoders before testing high-FPS presets."));
        }

        if (recommendations.Count == 0)
        {
            recommendations.Add(new SystemRecommendationDto(
                Id: "rec_system_ready",
                Severity: "info",
                Title: "System Ready for Emulator Profiles",
                Detail: $"CPU {sample.CpuPercent}% and {sample.RamAvailableMb} MB RAM available on {info.LogicalProcessorCount} logical cores.",
                SuggestedUserAction: "Stop target emulator processes cleanly before applying configuration profiles."));
        }

        var readiness = recommendations.Any(r => r.Severity == "warning")
            ? (sample.MemoryLoadPercent >= 90 ? "constrained" : "caution")
            : "ready";

        return new SystemOptimizationStatusDto(
            ReadinessStatus: readiness,
            CpuPercent: sample.CpuPercent,
            RamTotalMb: sample.RamTotalMb,
            RamAvailableMb: sample.RamAvailableMb,
            MemoryLoadPercent: sample.MemoryLoadPercent,
            LogicalCores: info.LogicalProcessorCount,
            Recommendations: recommendations,
            RecentHistory: historyService.GetRecent(15),
            SampledAt: sample.SampledAt);
    }
}

public sealed class OptimizationEngine(
    EmulatorDetectionCacheService emulatorCache,
    IEnumerable<IEmulatorConfigurationAdapter> configAdapters,
    OptimizationProfileService profileService,
    OptimizationValidationService validator,
    ConfigurationBackupService backupService,
    OptimizationHistoryService historyService,
    IFileContentStore fileStore,
    ISystemInfoProvider systemInfoProvider,
    ILogger<OptimizationEngine> logger) : IOptimizationEngine, IDisposable
{
    private readonly SemaphoreSlim _writeLock = new(1, 1);

    public async Task<(bool Found, EmulatorConfigurationDocumentDto? Config)> ReadConfigurationAsync(
        string emulatorId,
        CancellationToken cancellationToken)
    {
        var catalog = await emulatorCache.GetCatalogAsync(cancellationToken);
        var emulator = catalog.Emulators.FirstOrDefault(e =>
            string.Equals(e.EmulatorId, emulatorId, StringComparison.Ordinal));

        if (emulator is null)
        {
            return (false, null);
        }

        var adapter = FindAdapter(emulator.ProductType);
        if (adapter is null)
        {
            return (true, BuildUnsupportedDoc(emulator, $"No configuration adapter exists for '{emulator.ProductType}'."));
        }

        var sys = systemInfoProvider.GetSystemInfo();
        var doc = await adapter.ReadConfigurationAsync(emulator, sys.TotalRamMb, sys.LogicalProcessorCount, cancellationToken);
        return (true, doc);
    }

    public async Task<OptimizationPreviewDto> PreviewAsync(
        OptimizationPreviewRequestDto request,
        CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow.ToString("O");
        var (found, doc) = await ReadConfigurationAsync(request.EmulatorId, cancellationToken);
        if (!found || doc is null)
        {
            return new OptimizationPreviewDto(
                request.EmulatorId,
                request.InstanceId,
                request.ProfileId,
                CanApply: false,
                BlockedReason: $"Emulator '{request.EmulatorId}' not found.",
                RequiresRestart: true,
                IsCurrentlyRunning: false,
                Changes: [],
                GeneratedAt: now);
        }

        var resolvedTarget = ResolveTargetSettings(request.ProfileId, request.CustomSettings, out var profileErr);
        if (profileErr is not null || resolvedTarget is null)
        {
            return new OptimizationPreviewDto(
                request.EmulatorId,
                request.InstanceId,
                request.ProfileId,
                CanApply: false,
                BlockedReason: profileErr ?? "Invalid optimization profile.",
                RequiresRestart: true,
                IsCurrentlyRunning: doc.IsCurrentlyRunning,
                Changes: [],
                GeneratedAt: now);
        }

        var sys = systemInfoProvider.GetSystemInfo();
        var validation = validator.Validate(
            doc,
            request.InstanceId,
            resolvedTarget,
            sys.TotalRamMb,
            sys.LogicalProcessorCount,
            requireStoppedState: false);

        var diffs = validation.TargetInstance is not null
            ? OptimizationValidationService.ComputeDiff(validation.TargetInstance, resolvedTarget, doc.SettingsSchema)
            : [];

        var blocked = !validation.IsValid
            ? validation.Message
            : (doc.IsCurrentlyRunning
                ? "Emulator is currently running. Stop HD-Player.exe before applying changes so settings are not overwritten on exit."
                : null);

        return new OptimizationPreviewDto(
            EmulatorId: doc.EmulatorId,
            InstanceId: request.InstanceId,
            ProfileId: request.ProfileId,
            CanApply: validation.IsValid && !doc.IsCurrentlyRunning,
            BlockedReason: blocked,
            RequiresRestart: true,
            IsCurrentlyRunning: doc.IsCurrentlyRunning,
            Changes: diffs,
            GeneratedAt: now);
    }

    public async Task<(int StatusCode, OptimizationApplyResultDto Result)> ApplyAsync(
        OptimizationApplyRequestDto request,
        CancellationToken cancellationToken)
    {
        var opId = $"opt_{ConstantTimeSecurity.GenerateRandomToken(16)[..12]}";
        var now = DateTimeOffset.UtcNow.ToString("O");

        await _writeLock.WaitAsync(cancellationToken);
        try
        {
            // Steps 1-3: Identify emulator, validate version, read current configuration
            var catalog = await emulatorCache.GetCatalogAsync(cancellationToken);
            var emulator = catalog.Emulators.FirstOrDefault(e =>
                string.Equals(e.EmulatorId, request.EmulatorId, StringComparison.Ordinal));
            if (emulator is null)
            {
                return (StatusCodes.Status404NotFound, FailResult(opId, request, ApiErrorCodes.EmuNotFound, $"Emulator '{request.EmulatorId}' not found.", null, false, now));
            }

            var adapter = FindAdapter(emulator.ProductType);
            if (adapter is null)
            {
                return (StatusCodes.Status501NotImplemented, FailResult(opId, request, OptimizationErrorCodes.OptUnsupportedSetting, "Unsupported emulator product.", null, false, now));
            }

            var sys = systemInfoProvider.GetSystemInfo();
            var doc = await adapter.ReadConfigurationAsync(emulator, sys.TotalRamMb, sys.LogicalProcessorCount, cancellationToken);

            var resolvedTarget = ResolveTargetSettings(request.ProfileId, request.CustomSettings, out var profileErr);
            if (profileErr is not null || resolvedTarget is null)
            {
                return (StatusCodes.Status400BadRequest, FailResult(opId, request, ApiErrorCodes.ValidationError, profileErr ?? "Invalid profile.", null, false, now));
            }

            // Step 4: Validate requested settings + require stopped state
            var validation = validator.Validate(
                doc,
                request.InstanceId,
                resolvedTarget,
                sys.TotalRamMb,
                sys.LogicalProcessorCount,
                requireStoppedState: true);

            if (!validation.IsValid || validation.TargetInstance is null)
            {
                var status = validation.ErrorCode == OptimizationErrorCodes.EmuStopRequired
                    ? StatusCodes.Status409Conflict
                    : StatusCodes.Status400BadRequest;
                return (status, FailResult(opId, request, validation.ErrorCode ?? ApiErrorCodes.ValidationError, validation.Message ?? "Validation failed.", null, false, now));
            }

            var plannedDiffs = OptimizationValidationService.ComputeDiff(validation.TargetInstance, resolvedTarget, doc.SettingsSchema);

            // Step 5: Create mandatory pre-optimization SHA-256 backup
            ConfigurationBackupDto backup;
            try
            {
                backup = await backupService.CreateBackupAsync(
                    emulator,
                    request.InstanceId,
                    doc.ConfigFilePath,
                    "pre_optimization",
                    $"Pre-apply ({request.ProfileId}) on {request.InstanceId}",
                    cancellationToken);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Pre-optimization backup failed for {EmulatorId}; aborting write.", emulator.EmulatorId);
                return (StatusCodes.Status500InternalServerError, FailResult(opId, request, OptimizationErrorCodes.OptBackupFailed, "Pre-optimization backup failed; no configuration changes were written.", null, false, now));
            }

            // Step 6 & 7: Apply supported changes atomically & verify saved configuration
            try
            {
                var rawBefore = await fileStore.ReadAllTextAsync(doc.ConfigFilePath, cancellationToken);
                var parsed = BluestacksConfDocument.Parse(rawBefore);
                parsed.ApplyInstanceSettings(request.InstanceId, resolvedTarget);
                var serialized = parsed.Serialize();

                await fileStore.WriteAllTextAtomicAsync(doc.ConfigFilePath, serialized, cancellationToken);

                // Re-read from store and verify EVERY changed field persisted accurately!
                var postDoc = await adapter.ReadConfigurationAsync(emulator, sys.TotalRamMb, sys.LogicalProcessorCount, cancellationToken);
                var postInstance = postDoc.Instances.FirstOrDefault(i =>
                    string.Equals(i.InstanceId, request.InstanceId, StringComparison.Ordinal));

                if (postInstance is null || !VerifyAppliedMatchesTarget(postInstance, resolvedTarget))
                {
                    throw new InvalidOperationException("Post-write configuration verification mismatch.");
                }

                historyService.Record(new OptimizationHistoryItemDto(
                    opId, emulator.EmulatorId, emulator.ProductType, request.InstanceId,
                    "apply", request.ProfileId, "succeeded", backup.BackupId,
                    $"Applied '{request.ProfileId}' to {emulator.DisplayName} ({request.InstanceId}) with backup {backup.BackupId}.",
                    now));

                logger.LogInformation(
                    "Applied and verified optimization | OpId={OpId} | EmulatorId={EmulatorId} | Instance={InstanceId} | Profile={ProfileId} | BackupId={BackupId}",
                    opId, emulator.EmulatorId, request.InstanceId, request.ProfileId, backup.BackupId);

                return (StatusCodes.Status200OK, new OptimizationApplyResultDto(
                    OperationId: opId,
                    EmulatorId: emulator.EmulatorId,
                    InstanceId: request.InstanceId,
                    ProfileId: request.ProfileId,
                    Success: true,
                    Verified: true,
                    RolledBack: false,
                    BackupId: backup.BackupId,
                    Message: $"Applied and verified '{request.ProfileId}' settings for {emulator.DisplayName} ({request.InstanceId}).",
                    ErrorCode: null,
                    RestartRequired: true,
                    AppliedChanges: plannedDiffs,
                    CompletedAt: now));
            }
            catch (Exception ex)
            {
                // Step 9: Deterministic rollback after failed write or failed verification!
                logger.LogError(ex, "Optimization write/verification failed for {EmulatorId}; triggering rollback from {BackupId}.", emulator.EmulatorId, backup.BackupId);

                var rollbackOk = false;
                try
                {
                    var (restored, _, _, _) = await backupService.RestoreBackupAsync(
                        backup.BackupId, emulator, doc.ConfigFilePath, cancellationToken);
                    rollbackOk = restored;
                }
                catch (Exception rbEx)
                {
                    logger.LogError(rbEx, "Rollback failed after optimization write failure.");
                }

                historyService.Record(new OptimizationHistoryItemDto(
                    opId, emulator.EmulatorId, emulator.ProductType, request.InstanceId,
                    "apply", request.ProfileId, rollbackOk ? "rolled_back" : "failed", backup.BackupId,
                    rollbackOk
                        ? $"Apply failed verification and automatically rolled back to backup {backup.BackupId}."
                        : "Apply failed and automatic rollback encountered an error.",
                    now));

                return (
                    StatusCodes.Status422UnprocessableEntity,
                    FailResult(
                        opId,
                        request,
                        OptimizationErrorCodes.OptRollbackTriggered,
                        rollbackOk
                            ? $"Configuration write verification failed and changes were automatically rolled back to backup '{backup.BackupId}'."
                            : "Configuration write verification failed and automatic rollback could not complete.",
                        backup.BackupId,
                        rolledBack: rollbackOk,
                        now));
            }
        }
        finally
        {
            _writeLock.Release();
        }
    }

    public async Task<(int StatusCode, OptimizationApplyResultDto Result)> RollbackLastAsync(
        string emulatorId,
        CancellationToken cancellationToken)
    {
        var opId = $"rbk_{ConstantTimeSecurity.GenerateRandomToken(16)[..12]}";
        var now = DateTimeOffset.UtcNow.ToString("O");

        await _writeLock.WaitAsync(cancellationToken);
        try
        {
            var latestBackup = backupService.ListBackups(emulatorId)
                .FirstOrDefault(b => b.IntegrityVerified && b.Reason == "pre_optimization")
                ?? backupService.ListBackups(emulatorId).FirstOrDefault(b => b.IntegrityVerified);

            if (latestBackup is null)
            {
                return (
                    StatusCodes.Status404NotFound,
                    new OptimizationApplyResultDto(opId, emulatorId, string.Empty, "rollback", false, false, false, null,
                        "No valid verified backup was found to roll back.", ApiErrorCodes.EmuNotFound, false, [], now));
            }

            var catalog = await emulatorCache.GetCatalogAsync(cancellationToken);
            var emulator = catalog.Emulators.FirstOrDefault(e => string.Equals(e.EmulatorId, emulatorId, StringComparison.Ordinal));
            if (emulator is null)
            {
                return (
                    StatusCodes.Status404NotFound,
                    new OptimizationApplyResultDto(opId, emulatorId, latestBackup.InstanceId, "rollback", false, false, false, latestBackup.BackupId,
                        $"Emulator '{emulatorId}' not found.", ApiErrorCodes.EmuNotFound, false, [], now));
            }

            if (emulator.RunningStatus == "running")
            {
                return (
                    StatusCodes.Status409Conflict,
                    new OptimizationApplyResultDto(opId, emulatorId, latestBackup.InstanceId, "rollback", false, false, false, latestBackup.BackupId,
                        "Stop the running emulator before rolling back configuration.", OptimizationErrorCodes.EmuStopRequired, true, [], now));
            }

            var (_, doc) = await ReadConfigurationAsync(emulatorId, cancellationToken);
            if (doc is null || !doc.ConfigFileExists)
            {
                return (
                    StatusCodes.Status422UnprocessableEntity,
                    new OptimizationApplyResultDto(opId, emulatorId, latestBackup.InstanceId, "rollback", false, false, false, latestBackup.BackupId,
                        "Target configuration path could not be resolved.", ApiErrorCodes.EmuOperationFailed, false, [], now));
            }

            var (ok, errCode, errMsg, _) = await backupService.RestoreBackupAsync(
                latestBackup.BackupId, emulator, doc.ConfigFilePath, cancellationToken);

            historyService.Record(new OptimizationHistoryItemDto(
                opId, emulator.EmulatorId, emulator.ProductType, latestBackup.InstanceId,
                "rollback", "rollback", ok ? "succeeded" : "failed", latestBackup.BackupId,
                ok ? $"Rolled back to backup {latestBackup.BackupId}." : (errMsg ?? "Rollback failed."),
                now));

            return (
                ok ? StatusCodes.Status200OK : StatusCodes.Status422UnprocessableEntity,
                new OptimizationApplyResultDto(opId, emulatorId, latestBackup.InstanceId, "rollback", ok, ok, ok, latestBackup.BackupId,
                    ok ? $"Rolled back configuration to backup '{latestBackup.BackupId}'." : (errMsg ?? "Rollback failed."),
                    errCode, true, [], now));
        }
        finally
        {
            _writeLock.Release();
        }
    }

    public async Task<(int StatusCode, string? ErrorCode, string? ErrorMessage, ConfigurationBackupDto? Backup)>
        RestoreSpecificBackupAsync(string backupId, CancellationToken cancellationToken)
    {
        var list = backupService.ListBackups();
        var targetMeta = list.FirstOrDefault(b => string.Equals(b.BackupId, backupId, StringComparison.Ordinal));
        if (targetMeta is null)
        {
            return (StatusCodes.Status404NotFound, ApiErrorCodes.EmuNotFound, $"Backup '{backupId}' not found.", null);
        }

        await _writeLock.WaitAsync(cancellationToken);
        try
        {
            var catalog = await emulatorCache.GetCatalogAsync(cancellationToken);
            var emulator = catalog.Emulators.FirstOrDefault(e =>
                string.Equals(e.EmulatorId, targetMeta.EmulatorId, StringComparison.Ordinal));
            if (emulator is null)
            {
                return (StatusCodes.Status404NotFound, ApiErrorCodes.EmuNotFound, $"Target emulator '{targetMeta.EmulatorId}' not found.", null);
            }

            if (emulator.RunningStatus == "running")
            {
                return (StatusCodes.Status409Conflict, OptimizationErrorCodes.EmuStopRequired,
                    "Stop the running emulator before restoring a configuration backup.", null);
            }

            var (_, doc) = await ReadConfigurationAsync(emulator.EmulatorId, cancellationToken);
            if (doc is null || string.IsNullOrWhiteSpace(doc.ConfigFilePath))
            {
                return (StatusCodes.Status422UnprocessableEntity, ApiErrorCodes.EmuOperationFailed,
                    "Target emulator configuration path could not be resolved.", null);
            }

            var (ok, errCode, errMsg, restored) = await backupService.RestoreBackupAsync(
                backupId, emulator, doc.ConfigFilePath, cancellationToken);

            historyService.Record(new OptimizationHistoryItemDto(
                $"rst_{ConstantTimeSecurity.GenerateRandomToken(16)[..12]}",
                emulator.EmulatorId,
                emulator.ProductType,
                targetMeta.InstanceId,
                "restore",
                "backup",
                ok ? "succeeded" : "failed",
                backupId,
                ok ? $"Restored backup {backupId}." : (errMsg ?? "Restore failed."),
                DateTimeOffset.UtcNow.ToString("O")));

            return ok
                ? (StatusCodes.Status200OK, null, null, restored)
                : (errCode == OptimizationErrorCodes.OptBackupCorrupt ? StatusCodes.Status422UnprocessableEntity : StatusCodes.Status400BadRequest,
                    errCode, errMsg, restored);
        }
        finally
        {
            _writeLock.Release();
        }
    }

    private IEmulatorConfigurationAdapter? FindAdapter(string productType) =>
        configAdapters.FirstOrDefault(a =>
            string.Equals(a.ProductType, productType, StringComparison.OrdinalIgnoreCase));

    private OptimizationTargetSettingsDto? ResolveTargetSettings(
        string profileId,
        OptimizationTargetSettingsDto? custom,
        out string? error)
    {
        var spec = profileService.FindProfile(profileId);
        if (spec is null)
        {
            error = $"Unknown optimization profile '{profileId}'.";
            return null;
        }

        if (string.Equals(spec.Id, "custom", StringComparison.OrdinalIgnoreCase))
        {
            if (custom is null)
            {
                error = "Custom profile requires explicit target settings.";
                return null;
            }
            error = null;
            return custom;
        }

        error = null;
        return new OptimizationTargetSettingsDto(
            CpuCores: custom?.CpuCores ?? spec.TargetSettings.CpuCores,
            RamMb: custom?.RamMb ?? spec.TargetSettings.RamMb,
            FpsTarget: custom?.FpsTarget ?? spec.TargetSettings.FpsTarget,
            ResolutionWidth: custom?.ResolutionWidth ?? spec.TargetSettings.ResolutionWidth,
            ResolutionHeight: custom?.ResolutionHeight ?? spec.TargetSettings.ResolutionHeight,
            Dpi: custom?.Dpi ?? spec.TargetSettings.Dpi,
            GraphicsRenderer: custom?.GraphicsRenderer ?? spec.TargetSettings.GraphicsRenderer,
            VsyncEnabled: custom?.VsyncEnabled ?? spec.TargetSettings.VsyncEnabled,
            AstcTextureMode: custom?.AstcTextureMode ?? spec.TargetSettings.AstcTextureMode);
    }

    private static bool VerifyAppliedMatchesTarget(
        EmulatorInstanceConfigurationDto actual,
        OptimizationTargetSettingsDto expected)
    {
        if (expected.CpuCores.HasValue && actual.CpuCores != expected.CpuCores.Value) return false;
        if (expected.RamMb.HasValue && actual.RamMb != expected.RamMb.Value) return false;
        if (expected.FpsTarget.HasValue && actual.FpsTarget != expected.FpsTarget.Value) return false;
        if (expected.ResolutionWidth.HasValue && actual.ResolutionWidth != expected.ResolutionWidth.Value) return false;
        if (expected.ResolutionHeight.HasValue && actual.ResolutionHeight != expected.ResolutionHeight.Value) return false;
        if (expected.Dpi.HasValue && actual.Dpi != expected.Dpi.Value) return false;
        if (expected.VsyncEnabled.HasValue && actual.VsyncEnabled != expected.VsyncEnabled.Value) return false;
        if (!string.IsNullOrWhiteSpace(expected.GraphicsRenderer) &&
            !string.Equals(actual.GraphicsRenderer, expected.GraphicsRenderer, StringComparison.OrdinalIgnoreCase)) return false;
        if (!string.IsNullOrWhiteSpace(expected.AstcTextureMode) &&
            !string.Equals(actual.AstcTextureMode, expected.AstcTextureMode, StringComparison.OrdinalIgnoreCase)) return false;
        return true;
    }

    private static EmulatorConfigurationDocumentDto BuildUnsupportedDoc(DetectedEmulatorDto emu, string reason) =>
        new(emu.EmulatorId, emu.ProductType, emu.DisplayName, emu.Version, false, reason,
            string.Empty, false, true, emu.RunningStatus == "running", [], [], DateTimeOffset.UtcNow.ToString("O"));

    private static OptimizationApplyResultDto FailResult(
        string opId,
        OptimizationApplyRequestDto req,
        string code,
        string msg,
        string? backupId,
        bool rolledBack,
        string timestamp) =>
        new(opId, req.EmulatorId, req.InstanceId, req.ProfileId, false, false, rolledBack,
            backupId, msg, code, false, [], timestamp);

    public void Dispose() => _writeLock.Dispose();
}
