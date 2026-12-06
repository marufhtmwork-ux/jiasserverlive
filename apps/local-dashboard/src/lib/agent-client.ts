import type {
  AgentHealthDto,
  AgentLicenseStatusDto,
  AgentSessionDto,
  AgentStatusDto,
  AgentUpdateManifestDto,
  AgentUpdateStatusDto,
  AgentVersionDto,
  ApiEnvelope,
  BoosterStatusDto,
  ConfigurationBackupDto,
  DetectedEmulatorDto,
  EmulatorCatalogDto,
  EmulatorConfigurationDocumentDto,
  EmulatorProcessOperationResultDto,
  NetworkStatusDto,
  OptimizationApplyResultDto,
  OptimizationPreviewDto,
  OptimizationProfileSpecDto,
  OptimizationTargetSettingsDto,
  PairedClientDto,
  PairingCodeCreatedDto,
  PairingRequestOutcomeDto,
  PendingPairingApprovalDto,
  SystemOptimizationStatusDto,
  TelemetrySnapshotPayloadDto,
} from '@jiass/contracts';

export class AgentClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'AgentClientError';
    this.status = status;
    this.code = code;
  }
}

export function normalizeAgentBaseUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid URL such as http://127.0.0.1:4545 or http://192.168.1.105:4545');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP or HTTPS URLs are permitted.');
  }

  return `${parsed.protocol}//${parsed.host}`;
}

export function buildAgentWebSocketUrl(baseUrl: string): string {
  if (!baseUrl) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/v1/telemetry`;
  }

  const parsed = new URL(baseUrl);
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${parsed.host}/ws/v1/telemetry`;
}

export class AgentApiClient {
  private baseUrl: string;
  private csrfToken: string | null = null;

  constructor(baseUrl = '') {
    this.baseUrl = baseUrl;
  }

  setBaseUrl(baseUrl: string) {
    this.baseUrl = normalizeAgentBaseUrl(baseUrl);
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setCsrfToken(token: string | null) {
    this.csrfToken = token;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);

    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (method !== 'GET' && method !== 'HEAD' && this.csrfToken) {
      headers.set('X-CSRF-Token', this.csrfToken);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });

    let envelope: ApiEnvelope<T> | null = null;
    try {
      envelope = (await res.json()) as ApiEnvelope<T>;
    } catch {
      // Non-JSON network/proxy error
    }

    if (!res.ok || !envelope || !envelope.ok || envelope.data === null) {
      const code = envelope?.error?.code ?? `HTTP_${res.status}`;
      const message = envelope?.error?.message ?? `Agent request failed with HTTP ${res.status}`;
      throw new AgentClientError(message, res.status, code);
    }

    return envelope.data;
  }

  getHealth() {
    return this.request<AgentHealthDto>('/api/agent/health');
  }

  getStatus() {
    return this.request<AgentStatusDto>('/api/agent/status');
  }

  getVersion() {
    return this.request<AgentVersionDto>('/api/agent/version');
  }

  getSession() {
    return this.request<AgentSessionDto>('/api/agent/auth/session');
  }

  bootstrapHostSession() {
    return this.request<AgentSessionDto>('/api/agent/auth/host-session', { method: 'POST' });
  }

  logout() {
    return this.request<{ loggedOut: boolean }>('/api/agent/auth/logout', { method: 'POST' });
  }

  getNetworkAddresses() {
    return this.request<NetworkStatusDto>('/api/agent/network/addresses');
  }

  setLanEnabled(enabled: boolean) {
    return this.request<NetworkStatusDto>('/api/agent/network/lan', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    });
  }

  createPairingCode() {
    return this.request<PairingCodeCreatedDto>('/api/agent/pairing/codes', { method: 'POST' });
  }

  cancelPairingCode(challengeId: string) {
    return this.request<{ canceled: boolean }>(`/api/agent/pairing/codes/${encodeURIComponent(challengeId)}`, {
      method: 'DELETE',
    });
  }

  listPendingApprovals() {
    return this.request<PendingPairingApprovalDto[]>('/api/agent/pairing/approvals');
  }

  decideApproval(approvalId: string, approve: boolean) {
    const action = approve ? 'approve' : 'reject';
    return this.request<{ approvalId: string; approved: boolean }>(
      `/api/agent/pairing/approvals/${encodeURIComponent(approvalId)}/${action}`,
      { method: 'POST' },
    );
  }

  submitPairingRequest(payload: {
    challengeId?: string | null;
    pairingCode: string;
    deviceLabel: string;
    clientType: 'mobile' | 'laptop';
  }) {
    return this.request<PairingRequestOutcomeDto>('/api/agent/pairing/request', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  completePairing(approvalId: string) {
    return this.request<PairingRequestOutcomeDto>('/api/agent/pairing/complete', {
      method: 'POST',
      body: JSON.stringify({ approvalId }),
    });
  }

  listPairedDevices() {
    return this.request<PairedClientDto[]>('/api/agent/devices');
  }

  revokePairedDevice(clientId: string) {
    return this.request<{ revoked: boolean }>(`/api/agent/devices/${encodeURIComponent(clientId)}`, {
      method: 'DELETE',
    });
  }

  getEmulators() {
    return this.request<EmulatorCatalogDto>('/api/agent/emulators');
  }

  refreshEmulators() {
    return this.request<EmulatorCatalogDto>('/api/agent/emulators/refresh', { method: 'POST' });
  }

  getEmulator(id: string) {
    return this.request<DetectedEmulatorDto>(`/api/agent/emulators/${encodeURIComponent(id)}`);
  }

  startEmulator(id: string) {
    return this.request<EmulatorProcessOperationResultDto>(
      `/api/agent/emulators/${encodeURIComponent(id)}/start`,
      { method: 'POST' },
    );
  }

  shutdownEmulator(id: string, confirmed: boolean) {
    return this.request<EmulatorProcessOperationResultDto>(
      `/api/agent/emulators/${encodeURIComponent(id)}/shutdown`,
      {
        method: 'POST',
        body: JSON.stringify({ confirmed }),
      },
    );
  }

  restartEmulator(id: string, confirmed: boolean) {
    return this.request<EmulatorProcessOperationResultDto>(
      `/api/agent/emulators/${encodeURIComponent(id)}/restart`,
      {
        method: 'POST',
        body: JSON.stringify({ confirmed }),
      },
    );
  }

  getTelemetrySnapshot() {
    return this.request<TelemetrySnapshotPayloadDto>('/api/agent/telemetry/snapshot');
  }

  getEmulatorConfiguration(emulatorId: string) {
    return this.request<EmulatorConfigurationDocumentDto>(
      `/api/agent/emulators/${encodeURIComponent(emulatorId)}/configuration`,
    );
  }

  getOptimizationProfiles() {
    return this.request<OptimizationProfileSpecDto[]>('/api/agent/optimization/profiles');
  }

  getOptimizationStatus() {
    return this.request<SystemOptimizationStatusDto>('/api/agent/optimization/status');
  }

  getBoosterStatus() {
    return this.request<BoosterStatusDto>('/api/agent/optimization/booster');
  }

  setBoosterEnabled(enabled: boolean) {
    return this.request<BoosterStatusDto>('/api/agent/optimization/booster', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    });
  }

  previewOptimization(payload: {
    emulatorId: string;
    instanceId: string;
    profileId: string;
    customSettings?: OptimizationTargetSettingsDto | null;
  }) {
    return this.request<OptimizationPreviewDto>('/api/agent/optimization/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  applyOptimization(payload: {
    emulatorId: string;
    instanceId: string;
    profileId: string;
    customSettings?: OptimizationTargetSettingsDto | null;
    confirmed: boolean;
  }) {
    return this.request<OptimizationApplyResultDto>('/api/agent/optimization/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  rollbackOptimization(emulatorId: string, confirmed: boolean) {
    return this.request<OptimizationApplyResultDto>('/api/agent/optimization/rollback', {
      method: 'POST',
      body: JSON.stringify({ emulatorId, confirmed }),
    });
  }

  listBackups(emulatorId?: string) {
    const q = emulatorId ? `?emulatorId=${encodeURIComponent(emulatorId)}` : '';
    return this.request<ConfigurationBackupDto[]>(`/api/agent/backups${q}`);
  }

  createBackup(emulatorId: string, instanceId: string, notes?: string) {
    return this.request<ConfigurationBackupDto>('/api/agent/backups', {
      method: 'POST',
      body: JSON.stringify({ emulatorId, instanceId, notes }),
    });
  }

  restoreBackup(backupId: string, confirmed: boolean) {
    return this.request<ConfigurationBackupDto>(
      `/api/agent/backups/${encodeURIComponent(backupId)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify({ confirmed }),
      },
    );
  }

  deleteBackup(backupId: string) {
    return this.request<{ deleted: boolean }>(`/api/agent/backups/${encodeURIComponent(backupId)}`, {
      method: 'DELETE',
    });
  }

  getLicenseStatus() {
    return this.request<AgentLicenseStatusDto>('/api/agent/license/status');
  }

  activateLicenseKey(licenseKey: string, confirmed: boolean) {
    return this.request<AgentLicenseStatusDto>('/api/agent/license/activate', {
      method: 'POST',
      body: JSON.stringify({ licenseKey, confirmed }),
    });
  }

  syncLicenseLease() {
    return this.request<AgentLicenseStatusDto>('/api/agent/license/sync', {
      method: 'POST',
      body: JSON.stringify({ confirmed: true }),
    });
  }

  deactivateLicense(confirmed: boolean) {
    return this.request<AgentLicenseStatusDto>('/api/agent/license/deactivate', {
      method: 'POST',
      body: JSON.stringify({ confirmed }),
    });
  }

  getUpdateStatus() {
    return this.request<AgentUpdateStatusDto>('/api/agent/updates/status');
  }

  checkAgentUpdates(channel: 'stable' | 'beta' = 'stable') {
    return this.request<AgentUpdateStatusDto>(`/api/agent/updates/check?channel=${channel}`, {
      method: 'POST',
    });
  }

  verifyUpdateManifest(manifest: AgentUpdateManifestDto) {
    return this.request<AgentUpdateStatusDto>('/api/agent/updates/verify-manifest', {
      method: 'POST',
      body: JSON.stringify(manifest),
    });
  }
}
