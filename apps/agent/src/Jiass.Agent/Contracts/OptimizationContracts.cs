namespace Jiass.Agent.Contracts;

public static class OptimizationErrorCodes
{
    public const string OptUnsupportedSetting = "OPT_UNSUPPORTED_SETTING";
    public const string OptOutOfRange = "OPT_OUT_OF_RANGE";
    public const string OptBackupFailed = "OPT_BACKUP_FAILED";
    public const string OptBackupCorrupt = "OPT_BACKUP_CORRUPT";
    public const string OptRollbackTriggered = "OPT_ROLLBACK_TRIGGERED";
    public const string EmuStopRequired = "EMU_STOP_REQUIRED";
}

public sealed record EmulatorSettingDescriptorDto(
    string Key,
    string Label,
    string Category,
    string ValueType,
    bool Supported,
    string? UnsupportedReason,
    int? MinValue,
    int? MaxValue,
    string? DefaultValue,
    IReadOnlyList<string> AllowedValues,
    bool RestartRequired,
    bool RollbackSupported,
    IReadOnlyList<string> SupportedProducts,
    string SupportedVersions);

public sealed record EmulatorInstanceConfigurationDto(
    string InstanceId,
    string DisplayName,
    int CpuCores,
    int RamMb,
    int FpsTarget,
    bool EnableHighFps,
    int ResolutionWidth,
    int ResolutionHeight,
    int Dpi,
    string GraphicsRenderer,
    bool VsyncEnabled,
    string AstcTextureMode,
    bool VulkanSupported);

public sealed record EmulatorConfigurationDocumentDto(
    string EmulatorId,
    string ProductType,
    string DisplayName,
    string? Version,
    bool IsSupportedVersion,
    string? UnsupportedReason,
    string ConfigFilePath,
    bool ConfigFileExists,
    bool RequiresStopBeforeWrite,
    bool IsCurrentlyRunning,
    IReadOnlyList<EmulatorInstanceConfigurationDto> Instances,
    IReadOnlyList<EmulatorSettingDescriptorDto> SettingsSchema,
    string ReadAt);

public sealed record OptimizationTargetSettingsDto(
    int? CpuCores = null,
    int? RamMb = null,
    int? FpsTarget = null,
    int? ResolutionWidth = null,
    int? ResolutionHeight = null,
    int? Dpi = null,
    string? GraphicsRenderer = null,
    bool? VsyncEnabled = null,
    string? AstcTextureMode = null);

public sealed record OptimizationProfileSpecDto(
    string Id,
    string Name,
    string Tier,
    string Tagline,
    string Description,
    IReadOnlyList<string> RecommendedFor,
    string Notes,
    bool RestartRequired,
    long AdaptedToHostRamMb,
    int AdaptedToHostCores,
    OptimizationTargetSettingsDto TargetSettings);

public sealed record OptimizationPreviewDiffItemDto(
    string Key,
    string Label,
    string BeforeValue,
    string AfterValue,
    bool Changed,
    bool Supported,
    string? Reason);

public sealed record OptimizationPreviewDto(
    string EmulatorId,
    string InstanceId,
    string ProfileId,
    bool CanApply,
    string? BlockedReason,
    bool RequiresRestart,
    bool IsCurrentlyRunning,
    IReadOnlyList<OptimizationPreviewDiffItemDto> Changes,
    string GeneratedAt);

public sealed record ConfigurationBackupDto(
    string BackupId,
    string EmulatorId,
    string ProductType,
    string EmulatorDisplayName,
    string? EmulatorVersion,
    string InstanceId,
    string ConfigFileName,
    string Sha256,
    long ByteSize,
    string Reason,
    string CreatedAt,
    string? RestoredAt,
    bool IntegrityVerified,
    string Notes);

public sealed record OptimizationApplyResultDto(
    string OperationId,
    string EmulatorId,
    string InstanceId,
    string ProfileId,
    bool Success,
    bool Verified,
    bool RolledBack,
    string? BackupId,
    string Message,
    string? ErrorCode,
    bool RestartRequired,
    IReadOnlyList<OptimizationPreviewDiffItemDto> AppliedChanges,
    string CompletedAt);

public sealed record OptimizationHistoryItemDto(
    string OperationId,
    string EmulatorId,
    string ProductType,
    string InstanceId,
    string Action,
    string ProfileId,
    string Status,
    string? BackupId,
    string Summary,
    string Timestamp);

public sealed record SystemRecommendationDto(
    string Id,
    string Severity,
    string Title,
    string Detail,
    string SuggestedUserAction,
    bool AutomaticActionTaken = false);

public sealed record SystemOptimizationStatusDto(
    string ReadinessStatus,
    double CpuPercent,
    long RamTotalMb,
    long RamAvailableMb,
    int MemoryLoadPercent,
    int LogicalCores,
    IReadOnlyList<SystemRecommendationDto> Recommendations,
    IReadOnlyList<OptimizationHistoryItemDto> RecentHistory,
    string SampledAt);

public sealed record OptimizationPreviewRequestDto(
    string EmulatorId,
    string InstanceId,
    string ProfileId,
    OptimizationTargetSettingsDto? CustomSettings);

public sealed record OptimizationApplyRequestDto(
    string EmulatorId,
    string InstanceId,
    string ProfileId,
    OptimizationTargetSettingsDto? CustomSettings,
    bool Confirmed);

public sealed record OptimizationRollbackRequestDto(
    string EmulatorId,
    bool Confirmed);

public sealed record CreateBackupRequestDto(
    string EmulatorId,
    string InstanceId,
    string? Notes);

public sealed record RestoreBackupRequestDto(bool Confirmed);

public sealed record BoosterToggleRequestDto(bool Enabled);

public sealed record BoosterStatusDto(
    bool Enabled,
    string PriorityMode,
    int ActiveEmulatorProcessCount,
    IReadOnlyList<int> BoostedProcessIds,
    string? LastAppliedAt,
    string Summary);
