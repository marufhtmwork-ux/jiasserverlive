import type { EmulatorRunStatus, EmulatorType, LicenseStatus } from './common';

export interface HostTelemetrySnapshot {
  cpuPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  gpuPercent: number;
  gpuVramUsedMb: number;
  gpuVramTotalMb: number;
  timestamp: string;
  isDemoData: boolean;
}

export interface EmulatorCapabilities {
  supportsFpsConfig: boolean;
  supportsResolutionConfig: boolean;
  supportsCpuRamConfig: boolean;
  minCpuCores: number;
  maxCpuCores: number;
  minRamMb: number;
  maxRamMb: number;
  minFps: number;
  maxFps: number;
}

export interface EmulatorSettingsConfig {
  cpuCores: number;
  ramMb: number;
  fpsTarget: number;
  resolutionWidth: number;
  resolutionHeight: number;
  dpi: number;
  graphicsRenderer: 'DirectX' | 'OpenGL' | 'Vulkan';
  astcTextureMode: 'Disabled' | 'Software' | 'Hardware';
}

export interface EmulatorInstanceDto {
  adapterId: EmulatorType;
  instanceId: string;
  displayName: string;
  androidVersion: string;
  status: EmulatorRunStatus;
  pid: number | null;
  cpuPercent: number;
  ramMb: number;
  uptimeSeconds: number;
  settings: EmulatorSettingsConfig;
}

export interface EmulatorInstallationDto {
  adapterId: EmulatorType;
  displayName: string;
  processName: 'HD-Player.exe';
  isInstalled: boolean;
  version: string | null;
  installPath: string | null;
  capabilities: EmulatorCapabilities;
  instances: EmulatorInstanceDto[];
}

export type OptimizationProfileTier = 'balanced' | 'performance' | 'gaming';

export interface OptimizationProfileDto {
  id: string;
  tier: OptimizationProfileTier;
  name: string;
  tagline: string;
  description: string;
  recommendedFor: string[];
  targetSettings: Partial<EmulatorSettingsConfig>;
  estimatedRamImpact: string;
  requiresRestart: boolean;
}

export interface ConfigBackupDto {
  backupId: string;
  adapterId: EmulatorType;
  instanceId: string;
  reason: 'pre_optimization' | 'manual';
  sha256: string;
  createdAt: string;
  restoredAt: string | null;
  summary: string;
}

export interface LanNetworkInterfaceDto {
  interfaceName: string;
  ipAddress: string;
  lanUrl: string;
  isPrimary: boolean;
  networkProfile: 'Private' | 'Domain' | 'Public';
}

export interface PairedClientDto {
  clientId: string;
  deviceLabel: string;
  clientType: 'host' | 'laptop' | 'mobile';
  browserSummary: string;
  ipAddress: string;
  pairedAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

export interface LocalLicenseInfoDto {
  status: LicenseStatus | 'unlicensed';
  maskedKey: string | null;
  planName: string | null;
  deviceId: string | null;
  expiresAt: string | null;
  leaseExpiresAt: string | null;
  lastVerifiedAt: string | null;
}

export interface LocalAgentSettingsDto {
  port: number;
  lanRemoteEnabled: boolean;
  autoRestrictPublicWifi: boolean;
  autoBackupBeforeOptimize: boolean;
  monitoringIntervalSeconds: 1 | 2 | 5;
  compactDensity: boolean;
  highContrastCharts: boolean;
  launchWithWindows: boolean;
  openBrowserOnLogin: boolean;
  agentVersion: string;
  serviceName: string;
  localDbPath: string;
}

export interface LocalActivityItemDto {
  id: string;
  category: 'emulator' | 'optimization' | 'backup' | 'pairing' | 'agent';
  title: string;
  detail: string;
  status: 'info' | 'success' | 'warning';
  timestamp: string;
}

export const AGENT_PROTOCOL_VERSION = '1.0.0' as const;
export const AGENT_DEFAULT_PORT = 4545 as const;

export interface AgentHealthDto {
  status: 'healthy' | 'degraded' | 'stopping';
  ready: boolean;
  serviceName: string;
  displayName: string;
  agentVersion: string;
  protocolVersion: string;
  isWindowsService: boolean;
  checks: {
    kestrel: 'ok' | 'degraded';
    configuration: 'ok' | 'degraded';
    dpapi: 'ok' | 'unavailable';
    logging: 'ok' | 'degraded';
  };
}

export interface AgentStatusDto {
  state: 'running' | 'stopping';
  serviceName: string;
  displayName: string;
  processId: number;
  sessionId: number;
  isWindowsService: boolean;
  startedAt: string;
  uptimeSeconds: number;
  bindAddress: string;
  port: number;
  lanRemoteEnabled: boolean;
  pairingEnabled: boolean;
  lastHeartbeatAt: string;
}

export interface AgentVersionDto {
  serviceName: string;
  displayName: string;
  agentVersion: string;
  protocolVersion: string;
  minSupportedProtocolVersion: string;
  targetFramework: string;
  runtimeVersion: string;
  osPlatform: string;
}

export interface AgentSystemInfoDto {
  osDescription: string;
  osVersion: string;
  osArchitecture: string;
  processArchitecture: string;
  processorName: string;
  logicalProcessorCount: number;
  totalRamMb: number;
  availableRamMb: number;
  memoryLoadPercent: number;
}

export type EmulatorDetectionStatus =
  | 'Detected'
  | 'Running'
  | 'Stopped'
  | 'UnsupportedVersion'
  | 'Unknown'
  | 'AccessDenied';

export type EmulatorProcessRunStatus = 'running' | 'stopped' | 'unknown';
export type DetectionConfidenceLevel = 'high' | 'medium' | 'low' | 'none';

export interface DetectionEvidenceDto {
  source: string;
  detail: string;
  weight: number;
}

export interface EmulatorProcessDto {
  processId: number;
  processName: string;
  executablePath: string;
  startTime: string | null;
  sessionId: number;
  hasMainWindow: boolean;
  isResponding: boolean;
  emulatorId: string | null;
  productType: EmulatorType | 'unknown';
  classificationReason: string;
}

export interface DetectedEmulatorCapabilitiesDto {
  supportsStart: boolean;
  supportsGracefulShutdown: boolean;
  supportsRestart: boolean;
  startBlockedReason: string | null;
  shutdownBlockedReason: string | null;
  restartBlockedReason: string | null;
}

export interface DetectedEmulatorDto {
  emulatorId: string;
  productType: EmulatorType | 'unknown';
  displayName: string;
  installPath: string;
  executablePath: string;
  version: string | null;
  publisher: string | null;
  detectionStatus: EmulatorDetectionStatus;
  runningStatus: EmulatorProcessRunStatus;
  processId: number | null;
  processStartTime: string | null;
  confidence: DetectionConfidenceLevel;
  confidenceScore: number;
  evidence: DetectionEvidenceDto[];
  capabilities: DetectedEmulatorCapabilitiesDto;
  processes: EmulatorProcessDto[];
  lastDetectedAt: string;
}

export interface EmulatorCatalogDto {
  emulators: DetectedEmulatorDto[];
  unmatchedProcesses: EmulatorProcessDto[];
  cacheHit: boolean;
  refreshInProgress: boolean;
  partialFailures: string[];
  lastDetectedAt: string;
}

export interface EmulatorProcessOperationResultDto {
  emulatorId: string;
  operation: 'start' | 'shutdown' | 'restart';
  executed: boolean;
  outcome: string;
  message: string;
  affectedProcessIds: number[];
  timestamp: string;
}

export interface NetworkAddressDto {
  interfaceName: string;
  interfaceType: string;
  ipAddress: string;
  port: number;
  connectionStatus: string;
  isUsableForLan: boolean;
  isPrimary: boolean;
  excludeReason: string | null;
  url: string | null;
}

export interface NetworkStatusDto {
  lanEnabled: boolean;
  bindMode: 'loopback_only' | 'lan_private_interfaces';
  port: number;
  boundAddresses: string[];
  interfaces: NetworkAddressDto[];
  httpsEnabled: boolean;
  lastChangedAt: string;
}

export interface AgentSessionDto {
  authenticated: boolean;
  clientId: string | null;
  clientType: 'host' | 'mobile' | 'laptop' | null;
  deviceLabel: string | null;
  canManagePairing: boolean;
  canControlProcesses: boolean;
  csrfToken: string | null;
  expiresAt: string | null;
  lanEnabled: boolean;
}

export interface PairingCodeCreatedDto {
  challengeId: string;
  pairingCode: string;
  expiresAt: string;
  qrPayload: string;
  recommendedLanUrl: string | null;
}

export interface PendingPairingApprovalDto {
  approvalId: string;
  deviceLabel: string;
  clientType: 'mobile' | 'laptop';
  remoteIp: string;
  browserSummary: string;
  requestedAt: string;
  expiresAt: string;
}

export interface PairingRequestOutcomeDto {
  approvalId: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'expired';
  expiresAt: string;
}

export interface LiveSystemTelemetryDto {
  cpuPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramAvailableMb: number;
  memoryLoadPercent: number;
  gpuSupported: boolean;
  gpuPercent: number | null;
  gpuVramUsedMb: number | null;
  gpuVramTotalMb: number | null;
  sampledAt: string;
}

export interface TelemetrySnapshotPayloadDto {
  agentStatus: AgentStatusDto;
  system: LiveSystemTelemetryDto;
  emulators: EmulatorCatalogDto;
  network: NetworkStatusDto;
}

export interface TelemetryWsEventDto<T = unknown> {
  type:
    | 'telemetry.snapshot'
    | 'pairing.approval_requested'
    | 'pairing.device_updated'
    | 'network.status_changed'
    | 'pong';
  timestamp: string;
  data: T;
}

export interface EmulatorSettingDescriptorDto {
  key: string;
  label: string;
  category: 'performance' | 'display' | 'graphics';
  valueType: 'integer' | 'enum' | 'boolean';
  supported: boolean;
  unsupportedReason: string | null;
  minValue: number | null;
  maxValue: number | null;
  defaultValue: string | null;
  allowedValues: string[];
  restartRequired: boolean;
  rollbackSupported: boolean;
  supportedProducts: string[];
  supportedVersions: string;
}

export interface EmulatorInstanceConfigurationDto {
  instanceId: string;
  displayName: string;
  cpuCores: number;
  ramMb: number;
  fpsTarget: number;
  enableHighFps: boolean;
  resolutionWidth: number;
  resolutionHeight: number;
  dpi: number;
  graphicsRenderer: 'DirectX' | 'OpenGL' | 'Vulkan';
  vsyncEnabled: boolean;
  astcTextureMode: 'Disabled' | 'Software' | 'Hardware';
  vulkanSupported: boolean;
}

export interface EmulatorConfigurationDocumentDto {
  emulatorId: string;
  productType: EmulatorType | 'unknown';
  displayName: string;
  version: string | null;
  isSupportedVersion: boolean;
  unsupportedReason: string | null;
  configFilePath: string;
  configFileExists: boolean;
  requiresStopBeforeWrite: boolean;
  isCurrentlyRunning: boolean;
  instances: EmulatorInstanceConfigurationDto[];
  settingsSchema: EmulatorSettingDescriptorDto[];
  readAt: string;
}

export interface OptimizationTargetSettingsDto {
  cpuCores?: number;
  ramMb?: number;
  fpsTarget?: number;
  resolutionWidth?: number;
  resolutionHeight?: number;
  dpi?: number;
  graphicsRenderer?: 'DirectX' | 'OpenGL' | 'Vulkan';
  vsyncEnabled?: boolean;
  astcTextureMode?: 'Disabled' | 'Software' | 'Hardware';
}

export interface OptimizationProfileSpecDto {
  id: 'performance' | 'balanced' | 'low_resource' | 'custom';
  name: string;
  tier: OptimizationProfileTier | 'low_resource' | 'custom';
  tagline: string;
  description: string;
  recommendedFor: string[];
  notes: string;
  restartRequired: boolean;
  adaptedToHostRamMb: number;
  adaptedToHostCores: number;
  targetSettings: OptimizationTargetSettingsDto;
}

export interface OptimizationPreviewDiffItemDto {
  key: string;
  label: string;
  beforeValue: string;
  afterValue: string;
  changed: boolean;
  supported: boolean;
  reason: string | null;
}

export interface OptimizationPreviewDto {
  emulatorId: string;
  instanceId: string;
  profileId: string;
  canApply: boolean;
  blockedReason: string | null;
  requiresRestart: boolean;
  isCurrentlyRunning: boolean;
  changes: OptimizationPreviewDiffItemDto[];
  generatedAt: string;
}

export interface ConfigurationBackupDto {
  backupId: string;
  emulatorId: string;
  productType: string;
  emulatorDisplayName: string;
  emulatorVersion: string | null;
  instanceId: string;
  configFileName: string;
  sha256: string;
  byteSize: number;
  reason: 'pre_optimization' | 'manual' | 'pre_restore';
  createdAt: string;
  restoredAt: string | null;
  integrityVerified: boolean;
  notes: string;
}

export interface OptimizationApplyResultDto {
  operationId: string;
  emulatorId: string;
  instanceId: string;
  profileId: string;
  success: boolean;
  verified: boolean;
  rolledBack: boolean;
  backupId: string | null;
  message: string;
  errorCode: string | null;
  restartRequired: boolean;
  appliedChanges: OptimizationPreviewDiffItemDto[];
  completedAt: string;
}

export interface OptimizationHistoryItemDto {
  operationId: string;
  emulatorId: string;
  productType: string;
  instanceId: string;
  action: 'apply' | 'rollback' | 'restore';
  profileId: string;
  status: 'succeeded' | 'rolled_back' | 'failed';
  backupId: string | null;
  summary: string;
  timestamp: string;
}

export interface SystemRecommendationDto {
  id: string;
  severity: 'info' | 'warning';
  title: string;
  detail: string;
  suggestedUserAction: string;
  automaticActionTaken: false;
}

export interface SystemOptimizationStatusDto {
  readinessStatus: 'ready' | 'caution' | 'constrained';
  cpuPercent: number;
  ramTotalMb: number;
  ramAvailableMb: number;
  memoryLoadPercent: number;
  logicalCores: number;
  recommendations: SystemRecommendationDto[];
  recentHistory: OptimizationHistoryItemDto[];
  sampledAt: string;
}

export interface AgentLicenseStatusDto {
  status: 'active' | 'expired' | 'revoked' | 'suspended' | 'unlicensed';
  maskedKey: string | null;
  planName: string | null;
  deviceId: string | null;
  expiresAt: string | null;
  leaseExpiresAt: string | null;
  leaseVerifiedOffline: boolean;
  lastVerifiedAt: string | null;
  cloudBaseUrl: string;
  lastError: string | null;
}

export interface AgentUpdateManifestDto {
  version: string;
  channel: 'stable' | 'beta';
  fileName: string;
  fileSizeMb: number;
  downloadUrl: string;
  sha256Checksum: string;
  signatureBase64: string;
  signatureAlgorithm: string;
  minOsVersion: string;
  releaseNotes: string;
  isMandatory: boolean;
  publishedAt: string | null;
}

export interface AgentUpdateStatusDto {
  currentVersion: string;
  channel: 'stable' | 'beta';
  updateAvailable: boolean;
  latestRelease: AgentUpdateManifestDto | null;
  signatureVerified: boolean;
  hashVerified: boolean;
  compatibilityOk: boolean;
  authenticodeSigned: boolean;
  stagedVersion: string | null;
  rollbackAvailable: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export interface BoosterStatusDto {
  enabled: boolean;
  priorityMode: 'AboveNormal' | 'Normal';
  activeEmulatorProcessCount: number;
  boostedProcessIds: number[];
  lastAppliedAt: string | null;
  summary: string;
}
