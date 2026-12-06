import type { ApiEnvelope, EmulatorType } from './common';
import type {
  AgentReleaseDto,
  AuditLogDto,
  AuthSessionState,
  CloudDeviceDto,
  CloudUser,
  LicenseDto,
  PaymentRecordDto,
  PlanDto,
  SubscriptionDto,
  SupportTicketDto,
} from './cloud';
import type {
  ConfigBackupDto,
  EmulatorInstallationDto,
  EmulatorSettingsConfig,
  HostTelemetrySnapshot,
  LanNetworkInterfaceDto,
  LocalActivityItemDto,
  LocalLicenseInfoDto,
  OptimizationProfileDto,
  PairedClientDto,
} from './agent';

/**
 * Typed service ports for Phase 2 Cloudflare Pages Functions integration.
 * No network calls are implemented in Phase 1.
 */
export interface ICloudAuthClient {
  register(payload: { fullName: string; email: string; password: string }): Promise<ApiEnvelope<{ email: string }>>;
  login(payload: { email: string; password: string }): Promise<ApiEnvelope<AuthSessionState>>;
  logout(): Promise<ApiEnvelope<null>>;
  getMe(): Promise<ApiEnvelope<AuthSessionState>>;
  verifyEmail(token: string): Promise<ApiEnvelope<{ verified: boolean }>>;
  requestPasswordReset(email: string): Promise<ApiEnvelope<{ accepted: boolean }>>;
  resetPassword(payload: { token: string; newPassword: string }): Promise<ApiEnvelope<{ reset: boolean }>>;
}

export interface ICustomerPortalClient {
  getOverview(): Promise<
    ApiEnvelope<{
      user: CloudUser;
      subscriptions: SubscriptionDto[];
      licenses: LicenseDto[];
      devices: CloudDeviceDto[];
      latestRelease: AgentReleaseDto | null;
    }>
  >;
  getPlans(): Promise<ApiEnvelope<PlanDto[]>>;
  claimLicense(licenseKey: string): Promise<ApiEnvelope<LicenseDto>>;
  deactivateDevice(deviceId: string): Promise<ApiEnvelope<{ deviceId: string }>>;
}

export interface IAdminPortalClient {
  listCustomers(query?: string): Promise<ApiEnvelope<CloudUser[]>>;
  listLicenses(query?: string): Promise<ApiEnvelope<LicenseDto[]>>;
  listPlans(): Promise<ApiEnvelope<PlanDto[]>>;
  listDevices(): Promise<ApiEnvelope<CloudDeviceDto[]>>;
  listReleases(): Promise<ApiEnvelope<AgentReleaseDto[]>>;
  listPayments(): Promise<ApiEnvelope<PaymentRecordDto[]>>;
  listAuditLogs(): Promise<ApiEnvelope<AuditLogDto[]>>;
  listSupportTickets(): Promise<ApiEnvelope<SupportTicketDto[]>>;
}

/**
 * Typed service port for Phase 3-6 Windows Agent LAN integration.
 * Local dashboard interacts exclusively with the Windows Agent (:4545).
 */
export interface ILocalAgentClient {
  getHealth(): Promise<ApiEnvelope<{ status: string; serviceVersion: string; isLicensed: boolean }>>;
  getNetworkInfo(): Promise<ApiEnvelope<{ port: number; interfaces: LanNetworkInterfaceDto[] }>>;
  getTelemetrySnapshot(): Promise<ApiEnvelope<HostTelemetrySnapshot>>;
  getEmulators(): Promise<ApiEnvelope<EmulatorInstallationDto[]>>;
  startInstance(adapterId: EmulatorType, instanceId: string): Promise<ApiEnvelope<{ started: boolean }>>;
  stopInstance(adapterId: EmulatorType, instanceId: string): Promise<ApiEnvelope<{ stopped: boolean }>>;
  restartInstance(adapterId: EmulatorType, instanceId: string): Promise<ApiEnvelope<{ restarted: boolean }>>;
  getOptimizationProfiles(): Promise<ApiEnvelope<OptimizationProfileDto[]>>;
  previewOptimization(payload: {
    adapterId: EmulatorType;
    instanceId: string;
    settings: Partial<EmulatorSettingsConfig>;
  }): Promise<ApiEnvelope<{ current: EmulatorSettingsConfig; proposed: EmulatorSettingsConfig }>>;
  applyOptimization(payload: {
    adapterId: EmulatorType;
    instanceId: string;
    settings: Partial<EmulatorSettingsConfig>;
  }): Promise<ApiEnvelope<{ backupId: string }>>;
  listBackups(): Promise<ApiEnvelope<ConfigBackupDto[]>>;
  restoreBackup(backupId: string): Promise<ApiEnvelope<{ restored: boolean }>>;
  listPairedClients(): Promise<ApiEnvelope<PairedClientDto[]>>;
  revokePairedClient(clientId: string): Promise<ApiEnvelope<{ revoked: boolean }>>;
  getLicenseInfo(): Promise<ApiEnvelope<LocalLicenseInfoDto>>;
  getRecentActivity(): Promise<ApiEnvelope<LocalActivityItemDto[]>>;
}
