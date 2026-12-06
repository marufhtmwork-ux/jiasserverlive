import * as React from 'react';
import {
  AGENT_PROTOCOL_VERSION,
  type AgentHealthDto,
  type AgentLicenseStatusDto,
  type AgentSessionDto,
  type AgentStatusDto,
  type AgentUpdateStatusDto,
  type AgentVersionDto,
  type BoosterStatusDto,
  type ConfigBackupDto,
  ConfigurationBackupDto,
  DetectedEmulatorDto,
  EmulatorCatalogDto,
  EmulatorConfigurationDocumentDto,
  EmulatorInstallationDto,
  EmulatorSettingsConfig,
  EmulatorType,
  HostTelemetrySnapshot,
  LanNetworkInterfaceDto,
  LiveSystemTelemetryDto,
  LocalActivityItemDto,
  LocalAgentSettingsDto,
  LocalLicenseInfoDto,
  NetworkStatusDto,
  OptimizationApplyResultDto,
  OptimizationPreviewDto,
  OptimizationProfileDto,
  OptimizationProfileSpecDto,
  OptimizationTargetSettingsDto,
  PairedClientDto,
  PairingCodeCreatedDto,
  PendingPairingApprovalDto,
  SystemOptimizationStatusDto,
  TelemetryWsEventDto,
  TelemetrySnapshotPayloadDto,
} from '@jiass/contracts';
import {
  DEMO_AGENT_SETTINGS,
  DEMO_BACKUPS,
  DEMO_EMULATORS,
  DEMO_GAMING_PRESETS,
  DEMO_LICENSE_INFO,
  DEMO_PROFILES,
  type ExtendedGamingPreset,
  type TelemetryPoint,
} from '@/data/demo-agent-data';
import { useLocalToast } from '@/components/ui/ui-kit';
import {
  AgentApiClient,
  AgentClientError,
  buildAgentWebSocketUrl,
  normalizeAgentBaseUrl,
} from '@/lib/agent-client';

export type LocalNavKey =
  | 'overview'
  | 'emulators'
  | 'optimizer'
  | 'profiles'
  | 'monitor'
  | 'configuration'
  | 'devices'
  | 'license'
  | 'settings';

export type AgentConnectionState =
  | 'connecting'
  | 'pairing_required'
  | 'connected_ws'
  | 'connected_polling'
  | 'offline'
  | 'demo_mode';

interface LocalDemoContextValue {
  activePage: LocalNavKey;
  setActivePage: (key: LocalNavKey) => void;
  agentBaseUrl: string;
  setAgentBaseUrl: (url: string) => void;
  connectionState: AgentConnectionState;
  connectionError: string | null;
  isDemoMode: boolean;
  enterOfflineDemoMode: () => void;
  exitOfflineDemoMode: () => void;
  reconnectAgent: () => Promise<void>;
  session: AgentSessionDto | null;
  agentHealth: AgentHealthDto | null;
  agentStatus: AgentStatusDto | null;
  agentVersion: AgentVersionDto | null;
  networkStatus: NetworkStatusDto | null;
  liveTelemetry: LiveSystemTelemetryDto | null;
  liveCatalog: EmulatorCatalogDto | null;
  pendingApprovals: PendingPairingApprovalDto[];
  pairedClients: PairedClientDto[];
  bootstrapHostSession: () => Promise<void>;
  submitLanPairingRequest: (payload: {
    challengeId?: string | null;
    pairingCode: string;
    deviceLabel: string;
    clientType: 'mobile' | 'laptop';
  }) => Promise<{ approvalId: string; status: string; expiresAt: string }>;
  pollPairingCompletion: (approvalId: string) => Promise<string>;
  logoutSession: () => Promise<void>;
  toggleLanMode: (enabled: boolean) => Promise<void>;
  generatePairingCode: () => Promise<PairingCodeCreatedDto>;
  cancelPairingCode: (challengeId: string) => Promise<void>;
  decideApproval: (approvalId: string, approve: boolean) => Promise<void>;
  revokePairedClient: (clientId: string) => Promise<void>;
  refreshEmulators: () => Promise<void>;
  controlEmulator: (emulatorId: string, action: 'start' | 'shutdown' | 'restart') => Promise<void>;

  // Phase 6 Live Optimization, Configuration & Backups
  optimizationProfiles: OptimizationProfileSpecDto[];
  optimizationStatus: SystemOptimizationStatusDto | null;
  boosterStatus: BoosterStatusDto | null;
  toggleBooster: (enabled: boolean) => Promise<BoosterStatusDto>;
  liveBackups: ConfigurationBackupDto[];
  configDocuments: Record<string, EmulatorConfigurationDocumentDto>;
  loadEmulatorConfig: (emulatorId: string) => Promise<EmulatorConfigurationDocumentDto>;
  refreshOptimizationState: () => Promise<void>;
  previewOptimization: (payload: {
    emulatorId: string;
    instanceId: string;
    profileId: string;
    customSettings?: OptimizationTargetSettingsDto | null;
  }) => Promise<OptimizationPreviewDto>;
  applyOptimization: (payload: {
    emulatorId: string;
    instanceId: string;
    profileId: string;
    customSettings?: OptimizationTargetSettingsDto | null;
  }) => Promise<OptimizationApplyResultDto>;
  rollbackOptimization: (emulatorId: string) => Promise<OptimizationApplyResultDto>;
  createLiveBackup: (emulatorId: string, instanceId: string, notes?: string) => Promise<ConfigurationBackupDto>;
  restoreLiveBackup: (backupId: string) => Promise<void>;
  deleteLiveBackup: (backupId: string) => Promise<void>;

  // Phase 7 Cloud License & Signed Update Verification
  protocolCompatible: boolean;
  liveLicenseStatus: AgentLicenseStatusDto | null;
  updateStatus: AgentUpdateStatusDto | null;
  activateLiveLicense: (licenseKey: string) => Promise<AgentLicenseStatusDto>;
  syncLiveLicense: () => Promise<AgentLicenseStatusDto>;
  deactivateLiveLicense: () => Promise<AgentLicenseStatusDto>;
  checkAgentUpdates: (channel?: 'stable' | 'beta') => Promise<AgentUpdateStatusDto>;

  // Compatibility / Dev-only Preview placeholders
  agentConnectedPreview: boolean;
  setAgentConnectedPreview: (connected: boolean) => void;
  hostSnapshot: HostTelemetrySnapshot;
  telemetrySeries: TelemetryPoint[];
  emulators: EmulatorInstallationDto[];
  profiles: OptimizationProfileDto[];
  gamingPresets: ExtendedGamingPreset[];
  backups: ConfigBackupDto[];
  networkInterfaces: LanNetworkInterfaceDto[];
  licenseInfo: LocalLicenseInfoDto;
  settings: LocalAgentSettingsDto;
  activity: LocalActivityItemDto[];
  simulateEmulatorAction: (adapterId: EmulatorType, instanceId: string, action: 'open' | 'restart' | 'stop') => void;
  simulateApplySettings: (
    adapterId: EmulatorType,
    instanceId: string,
    patch: Partial<EmulatorSettingsConfig>,
    sourceLabel: string,
  ) => void;
  simulateCreateBackup: (adapterId: EmulatorType, instanceId: string) => void;
  simulateRestoreBackup: (backupId: string) => void;
  updateSettingsDemo: (patch: Partial<LocalAgentSettingsDto>) => void;
}

const LocalDemoCtx = React.createContext<LocalDemoContextValue | null>(null);

function isLoopbackLocation(): boolean {
  const h = window.location.hostname.toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

export function LocalDemoProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useLocalToast();
  const clientRef = React.useRef<AgentApiClient>(new AgentApiClient(''));

  const [activePage, setActivePage] = React.useState<LocalNavKey>('overview');
  const [agentBaseUrl, setAgentBaseUrlState] = React.useState('');
  const [connectionState, setConnectionState] = React.useState<AgentConnectionState>('connecting');
  const [connectionError, setConnectionError] = React.useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = React.useState(false);

  const [session, setSession] = React.useState<AgentSessionDto | null>(null);
  const [agentHealth, setAgentHealth] = React.useState<AgentHealthDto | null>(null);
  const [agentStatus, setAgentStatus] = React.useState<AgentStatusDto | null>(null);
  const [agentVersion, setAgentVersion] = React.useState<AgentVersionDto | null>(null);
  const [networkStatus, setNetworkStatus] = React.useState<NetworkStatusDto | null>(null);
  const [liveTelemetry, setLiveTelemetry] = React.useState<LiveSystemTelemetryDto | null>(null);
  const [liveCatalog, setLiveCatalog] = React.useState<EmulatorCatalogDto | null>(null);
  const [pendingApprovals, setPendingApprovals] = React.useState<PendingPairingApprovalDto[]>([]);
  const [pairedClients, setPairedClients] = React.useState<PairedClientDto[]>([]);
  const [optimizationProfiles, setOptimizationProfiles] = React.useState<OptimizationProfileSpecDto[]>([]);
  const [optimizationStatus, setOptimizationStatus] = React.useState<SystemOptimizationStatusDto | null>(null);
  const [boosterStatus, setBoosterStatus] = React.useState<BoosterStatusDto | null>(null);
  const [liveBackups, setLiveBackups] = React.useState<ConfigurationBackupDto[]>([]);
  const [configDocuments, setConfigDocuments] = React.useState<Record<string, EmulatorConfigurationDocumentDto>>({});
  const [liveLicenseStatus, setLiveLicenseStatus] = React.useState<AgentLicenseStatusDto | null>(null);
  const [updateStatus, setUpdateStatus] = React.useState<AgentUpdateStatusDto | null>(null);
  const [telemetrySeries, setTelemetrySeries] = React.useState<TelemetryPoint[]>([]);
  const [activity, setActivity] = React.useState<LocalActivityItemDto[]>([]);

  // Dev-only offline UI preview states (disabled in production builds via import.meta.env.DEV)
  const [demoEmulators] = React.useState<EmulatorInstallationDto[]>(() => (import.meta.env.DEV ? DEMO_EMULATORS : []));
  const [profiles] = React.useState<OptimizationProfileDto[]>(() => (import.meta.env.DEV ? DEMO_PROFILES : []));
  const [gamingPresets] = React.useState<ExtendedGamingPreset[]>(() => (import.meta.env.DEV ? DEMO_GAMING_PRESETS : []));
  const [backups] = React.useState<ConfigBackupDto[]>(() => (import.meta.env.DEV ? DEMO_BACKUPS : []));
  const [settings, setSettings] = React.useState<LocalAgentSettingsDto>({
    ...DEMO_AGENT_SETTINGS,
    agentVersion: '1.0.0',
  });

  const pushActivity = React.useCallback(
    (
      category: LocalActivityItemDto['category'],
      title: string,
      detail: string,
      status: LocalActivityItemDto['status'] = 'info',
    ) => {
      setActivity((prev) => [
        { id: `act_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`, category, title, detail, status, timestamp: new Date().toISOString() },
        ...prev.slice(0, 29),
      ]);
    },
    [],
  );

  const appendTelemetrySample = React.useCallback((sample: LiveSystemTelemetryDto) => {
    setLiveTelemetry(sample);
    const label = new Date(sample.sampledAt).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setTelemetrySeries((prev) => [
      ...prev.slice(-29),
      {
        time: label,
        cpu: Math.round(sample.cpuPercent * 10) / 10,
        ram: sample.memoryLoadPercent,
        gpu: 0,
      },
    ]);
  }, []);

  const refreshOptimizationState = React.useCallback(async () => {
    const api = clientRef.current;
    const [profs, status, bkps, booster] = await Promise.all([
      api.getOptimizationProfiles(),
      api.getOptimizationStatus(),
      api.listBackups(),
      api.getBoosterStatus().catch(() => null),
    ]);
    setOptimizationProfiles(profs);
    setOptimizationStatus(status);
    setLiveBackups(bkps);
    if (booster) setBoosterStatus(booster);
  }, []);

  const refreshAuthenticatedData = React.useCallback(async () => {
    const api = clientRef.current;
    const [snapshot, devices, profs, optStatus, bkps, booster] = await Promise.all([
      api.getTelemetrySnapshot(),
      api.listPairedDevices(),
      api.getOptimizationProfiles(),
      api.getOptimizationStatus(),
      api.listBackups(),
      api.getBoosterStatus().catch(() => null),
    ]);

    setAgentStatus(snapshot.agentStatus);
    appendTelemetrySample(snapshot.system);
    setLiveCatalog(snapshot.emulators);
    setNetworkStatus(snapshot.network);
    setPairedClients(devices);
    setOptimizationProfiles(profs);
    setOptimizationStatus(optStatus);
    setLiveBackups(bkps);
    if (booster) setBoosterStatus(booster);

    try {
      const [vers, lic, upd] = await Promise.all([
        api.getVersion(),
        api.getLicenseStatus(),
        api.getUpdateStatus(),
      ]);
      setAgentVersion(vers);
      setLiveLicenseStatus(lic);
      setUpdateStatus(upd);
    } catch {
      // Optional during offline transitions
    }
  }, [appendTelemetrySample]);

  const reconnectAgent = React.useCallback(async () => {
    if (isDemoMode) return;

    const api = clientRef.current;
    setConnectionState('connecting');
    setConnectionError(null);

    try {
      const health = await api.getHealth();
      setAgentHealth(health);

      const sess = await api.getSession();
      api.setCsrfToken(sess.csrfToken);
      setSession(sess);

      if (!sess.authenticated) {
        if (isLoopbackLocation() && (!api.getBaseUrl() || api.getBaseUrl().includes('127.0.0.1') || api.getBaseUrl().includes('localhost'))) {
          // Automatic loopback host bootstrap session on PC browser
          const hostSession = await api.bootstrapHostSession();
          api.setCsrfToken(hostSession.csrfToken);
          setSession(hostSession);
          await refreshAuthenticatedData();
          const approvals = await api.listPendingApprovals();
          setPendingApprovals(approvals);
          setConnectionState('connected_polling');
          pushActivity('agent', 'Connected to Windows Agent', `Host session established on :${health.protocolVersion}`, 'success');
          return;
        }

        setConnectionState('pairing_required');
        return;
      }

      await refreshAuthenticatedData();
      if (sess.canManagePairing) {
        const approvals = await api.listPendingApprovals();
        setPendingApprovals(approvals);
      }
      setConnectionState('connected_polling');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach JIASS Windows Agent.';
      setConnectionError(msg);
      setConnectionState('offline');
    }
  }, [isDemoMode, pushActivity, refreshAuthenticatedData]);

  React.useEffect(() => {
    void reconnectAgent();
  }, [reconnectAgent]);

  // Authenticated WebSocket live telemetry + instant pairing approval pushes
  React.useEffect(() => {
    if (isDemoMode || !session?.authenticated) {
      return;
    }

    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const connectWs = () => {
      if (closed) return;
      const wsUrl = buildAgentWebSocketUrl(clientRef.current.getBaseUrl());
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        attempt = 0;
        setConnectionState('connected_ws');
        setConnectionError(null);
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send('ping');
          }
        }, 12000);
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data as string) as TelemetryWsEventDto;
          if (parsed.type === 'telemetry.snapshot') {
            const payload = parsed.data as TelemetrySnapshotPayloadDto;
            setAgentStatus(payload.agentStatus);
            appendTelemetrySample(payload.system);
            setLiveCatalog(payload.emulators);
            setNetworkStatus(payload.network);
          } else if (parsed.type === 'pairing.approval_requested') {
            const req = parsed.data as PendingPairingApprovalDto;
            setPendingApprovals((prev) => [req, ...prev.filter((p) => p.approvalId !== req.approvalId)]);
            pushToast({
              tone: 'warning',
              title: `Pairing Request: ${req.deviceLabel}`,
              description: `Approve or reject ${req.remoteIp} in Device Management.`,
            });
            pushActivity('pairing', `Pairing request from ${req.deviceLabel}`, req.remoteIp, 'warning');
          } else if (parsed.type === 'network.status_changed') {
            const nextNet = parsed.data as NetworkStatusDto;
            setNetworkStatus(nextNet);
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onclose = (ev) => {
        if (pingTimer) clearInterval(pingTimer);
        if (closed) return;

        if (ev.code === 4001) {
          // Revoked or expired session! Immediately drop to pairing required.
          setSession(null);
          clientRef.current.setCsrfToken(null);
          setConnectionState('pairing_required');
          setConnectionError('Session revoked or expired. Pair again to reconnect.');
          pushToast({
            tone: 'warning',
            title: 'Session Revoked',
            description: 'This browser session was revoked or expired.',
          });
          return;
        }

        setConnectionState('connected_polling');
        const delayMs = Math.min(12000, 2000 * Math.pow(2, attempt));
        attempt++;
        reconnectTimer = setTimeout(connectWs, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connectWs();

    return () => {
      closed = true;
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [appendTelemetrySample, isDemoMode, pushActivity, pushToast, session?.authenticated]);

  const setAgentBaseUrl = (url: string) => {
    const normalized = normalizeAgentBaseUrl(url);
    clientRef.current.setBaseUrl(normalized);
    setAgentBaseUrlState(normalized);
  };

  const enterOfflineDemoMode = () => {
    if (!import.meta.env.DEV) {
      return;
    }
    setIsDemoMode(true);
    setConnectionState('demo_mode');
  };

  const exitOfflineDemoMode = () => {
    setIsDemoMode(false);
    void reconnectAgent();
  };

  const bootstrapHostSession = async () => {
    const hostSession = await clientRef.current.bootstrapHostSession();
    clientRef.current.setCsrfToken(hostSession.csrfToken);
    setSession(hostSession);
    await reconnectAgent();
  };

  const submitLanPairingRequest = async (payload: {
    challengeId?: string | null;
    pairingCode: string;
    deviceLabel: string;
    clientType: 'mobile' | 'laptop';
  }) => {
    return clientRef.current.submitPairingRequest(payload);
  };

  const pollPairingCompletion = async (approvalId: string): Promise<string> => {
    const res = await clientRef.current.completePairing(approvalId);
    if (res.status === 'approved') {
      await reconnectAgent();
    }
    return res.status;
  };

  const logoutSession = async () => {
    try {
      await clientRef.current.logout();
    } finally {
      clientRef.current.setCsrfToken(null);
      setSession(null);
      setConnectionState('pairing_required');
    }
  };

  const toggleLanMode = async (enabled: boolean) => {
    const updated = await clientRef.current.setLanEnabled(enabled);
    setNetworkStatus(updated);
    pushActivity(
      'pairing',
      enabled ? 'Enabled Private LAN Access' : 'Switched to Loopback-Only Mode',
      enabled ? `Bound: ${updated.boundAddresses.join(', ')}` : '127.0.0.1 only',
      enabled ? 'success' : 'warning',
    );
    pushToast({
      tone: enabled ? 'success' : 'warning',
      title: enabled ? 'LAN Mode Enabled' : 'Loopback-Only Mode Active',
      description: enabled
        ? `Bound private interfaces: ${updated.boundAddresses.join(', ')}`
        : 'All remote LAN access is now blocked.',
    });
  };

  const generatePairingCode = async () => {
    const created = await clientRef.current.createPairingCode();
    pushActivity('pairing', 'Generated single-use pairing code', `Challenge ${created.challengeId}`);
    return created;
  };

  const cancelPairingCode = async (challengeId: string) => {
    await clientRef.current.cancelPairingCode(challengeId);
    pushActivity('pairing', 'Canceled active pairing challenge', challengeId, 'warning');
  };

  const decideApproval = async (approvalId: string, approve: boolean) => {
    await clientRef.current.decideApproval(approvalId, approve);
    setPendingApprovals((prev) => prev.filter((p) => p.approvalId !== approvalId));
    if (approve) {
      setTimeout(async () => {
        try {
          const devices = await clientRef.current.listPairedDevices();
          setPairedClients(devices);
        } catch {
          // Ignore transient
        }
      }, 1000);
    }
    pushToast({
      tone: approve ? 'success' : 'warning',
      title: approve ? 'Device Approved' : 'Device Rejected',
    });
  };

  const revokePairedClient = async (clientId: string) => {
    await clientRef.current.revokePairedDevice(clientId);
    setPairedClients((prev) => prev.filter((c) => c.clientId !== clientId));
    pushActivity('pairing', `Revoked client ${clientId}`, 'Session & WebSocket closed immediately', 'warning');
    pushToast({ tone: 'warning', title: 'Paired Device Revoked' });
  };

  const refreshEmulators = async () => {
    const catalog = await clientRef.current.refreshEmulators();
    setLiveCatalog(catalog);
    pushActivity('emulator', 'Refreshed emulator detection', `${catalog.emulators.length} detected installation(s)`);
  };

  const controlEmulator = async (emulatorId: string, action: 'start' | 'shutdown' | 'restart') => {
    try {
      const res =
        action === 'start'
          ? await clientRef.current.startEmulator(emulatorId)
          : action === 'shutdown'
            ? await clientRef.current.shutdownEmulator(emulatorId, true)
            : await clientRef.current.restartEmulator(emulatorId, true);

      pushToast({ tone: 'success', title: res.message });
      pushActivity('emulator', `${action.toUpperCase()} executed`, res.message, 'success');
      await refreshEmulators();
    } catch (err) {
      const message = err instanceof AgentClientError ? err.message : 'Process control operation blocked.';
      pushToast({ tone: 'warning', title: `Unable to ${action} emulator`, description: message });
      pushActivity('emulator', `${action.toUpperCase()} blocked`, message, 'warning');
    }
  };

  const loadEmulatorConfig = React.useCallback(async (emulatorId: string) => {
    const doc = await clientRef.current.getEmulatorConfiguration(emulatorId);
    setConfigDocuments((prev) => ({ ...prev, [emulatorId]: doc }));
    return doc;
  }, []);

  const previewOptimization = async (payload: {
    emulatorId: string;
    instanceId: string;
    profileId: string;
    customSettings?: OptimizationTargetSettingsDto | null;
  }) => {
    return clientRef.current.previewOptimization(payload);
  };

  const toggleBooster = async (enabled: boolean) => {
    if (isDemoMode) {
      const next: BoosterStatusDto = {
        enabled,
        priorityMode: enabled ? 'AboveNormal' : 'Normal',
        activeEmulatorProcessCount: 0,
        boostedProcessIds: [],
        lastAppliedAt: new Date().toISOString(),
        summary: enabled
          ? 'Booster ON — Ready to apply AboveNormal CPU priority automatically when your emulator runs.'
          : 'Booster OFF — Running emulators use standard Normal Windows CPU scheduling.',
      };
      setBoosterStatus(next);
      pushToast({ tone: enabled ? 'success' : 'info', title: enabled ? 'Booster Turned ON' : 'Booster Turned OFF' });
      return next;
    }

    const res = await clientRef.current.setBoosterEnabled(enabled);
    setBoosterStatus(res);
    pushToast({
      tone: res.enabled ? 'success' : 'info',
      title: res.enabled ? 'Emulator Booster Turned ON' : 'Emulator Booster Turned OFF',
      description: res.summary,
    });
    pushActivity('optimization', `Booster ${res.enabled ? 'Enabled' : 'Disabled'}`, res.summary, res.enabled ? 'success' : 'info');
    return res;
  };

  const applyOptimization = async (payload: {
    emulatorId: string;
    instanceId: string;
    profileId: string;
    customSettings?: OptimizationTargetSettingsDto | null;
  }) => {
    const res = await clientRef.current.applyOptimization({ ...payload, confirmed: true });
    pushToast({ tone: res.success ? 'success' : 'warning', title: res.message });
    pushActivity('optimization', `Applied ${payload.profileId}`, res.message, res.success ? 'success' : 'warning');
    await Promise.all([refreshOptimizationState(), loadEmulatorConfig(payload.emulatorId)]);
    return res;
  };

  const rollbackOptimization = async (emulatorId: string) => {
    const res = await clientRef.current.rollbackOptimization(emulatorId, true);
    pushToast({ tone: res.success ? 'success' : 'warning', title: res.message });
    pushActivity('backup', 'Rolled back configuration', res.message, 'warning');
    await Promise.all([refreshOptimizationState(), loadEmulatorConfig(emulatorId)]);
    return res;
  };

  const createLiveBackup = async (emulatorId: string, instanceId: string, notes?: string) => {
    const bkp = await clientRef.current.createBackup(emulatorId, instanceId, notes);
    pushToast({ tone: 'success', title: 'Configuration backup created', description: bkp.backupId });
    pushActivity('backup', `Created backup ${bkp.backupId}`, bkp.notes, 'success');
    await refreshOptimizationState();
    return bkp;
  };

  const restoreLiveBackup = async (backupId: string) => {
    const restored = await clientRef.current.restoreBackup(backupId, true);
    pushToast({ tone: 'success', title: `Restored backup ${restored.backupId}` });
    pushActivity('backup', `Restored backup ${restored.backupId}`, restored.notes, 'warning');
    await Promise.all([refreshOptimizationState(), loadEmulatorConfig(restored.emulatorId)]);
  };

  const deleteLiveBackup = async (backupId: string) => {
    await clientRef.current.deleteBackup(backupId);
    setLiveBackups((prev) => prev.filter((b) => b.backupId !== backupId));
    pushToast({ tone: 'info', title: 'Backup deleted' });
  };

  const activateLiveLicense = async (licenseKey: string) => {
    const res = await clientRef.current.activateLicenseKey(licenseKey, true);
    setLiveLicenseStatus(res);
    pushToast({
      tone: res.status === 'active' ? 'success' : 'warning',
      title: res.status === 'active' ? 'License activated on this PC' : `License status: ${res.status}`,
      description: res.maskedKey ?? res.lastError ?? undefined,
    });
    return res;
  };

  const syncLiveLicense = async () => {
    const res = await clientRef.current.syncLicenseLease();
    setLiveLicenseStatus(res);
    pushToast({
      tone: res.lastError ? 'warning' : 'success',
      title: res.lastError ? 'Cloud license sync warning' : 'Cloud lease verified',
      description: res.lastError ?? res.planName ?? undefined,
    });
    return res;
  };

  const deactivateLiveLicense = async () => {
    const res = await clientRef.current.deactivateLicense(true);
    setLiveLicenseStatus(res);
    pushToast({ tone: 'info', title: 'Device deactivated from license' });
    return res;
  };

  const checkAgentUpdates = async (channel: 'stable' | 'beta' = 'stable') => {
    const res = await clientRef.current.checkAgentUpdates(channel);
    setUpdateStatus(res);
    pushToast({
      tone: res.lastError ? 'warning' : 'info',
      title: res.updateAvailable ? `Update ${res.latestRelease?.version ?? ''} available` : 'Agent is up to date',
      description: res.lastError ?? `Checked channel: ${res.channel}`,
    });
    return res;
  };

  const protocolCompatible = React.useMemo(() => {
    if (!agentVersion) return true;
    const min = agentVersion.minSupportedProtocolVersion;
    const max = agentVersion.protocolVersion;
    return AGENT_PROTOCOL_VERSION >= min && AGENT_PROTOCOL_VERSION <= max;
  }, [agentVersion]);

  // Real telemetry snapshot wrapper (non-demo when connected)
  const hostSnapshot: HostTelemetrySnapshot = liveTelemetry
    ? {
        cpuPercent: liveTelemetry.cpuPercent,
        ramUsedMb: liveTelemetry.ramUsedMb,
        ramTotalMb: liveTelemetry.ramTotalMb,
        gpuPercent: liveTelemetry.gpuPercent ?? 0,
        gpuVramUsedMb: liveTelemetry.gpuVramUsedMb ?? 0,
        gpuVramTotalMb: liveTelemetry.gpuVramTotalMb ?? 0,
        timestamp: liveTelemetry.sampledAt,
        isDemoData: isDemoMode,
      }
    : {
        cpuPercent: 0,
        ramUsedMb: 0,
        ramTotalMb: 1,
        gpuPercent: 0,
        gpuVramUsedMb: 0,
        gpuVramTotalMb: 0,
        timestamp: new Date().toISOString(),
        isDemoData: false,
      };

  const legacyNetworkInterfaces: LanNetworkInterfaceDto[] = (networkStatus?.interfaces ?? []).map((i) => ({
    interfaceName: `${i.interfaceName} (${i.interfaceType})`,
    ipAddress: i.ipAddress,
    lanUrl: i.url ?? `Excluded: ${i.excludeReason ?? 'Unavailable'}`,
    isPrimary: i.isPrimary,
    networkProfile: 'Private',
  }));

  const simulateApplySettings = () => undefined;
  const simulateCreateBackup = () => undefined;
  const simulateRestoreBackup = () => undefined;

  const updateSettingsDemo = (patch: Partial<LocalAgentSettingsDto>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const activeEmulators: DetectedEmulatorDto[] = liveCatalog?.emulators ?? [];

  return (
    <LocalDemoCtx.Provider
      value={{
        activePage,
        setActivePage,
        agentBaseUrl,
        setAgentBaseUrl,
        connectionState,
        connectionError,
        isDemoMode,
        enterOfflineDemoMode,
        exitOfflineDemoMode,
        reconnectAgent,
        session,
        agentHealth,
        agentStatus,
        agentVersion,
        networkStatus,
        liveTelemetry,
        liveCatalog: liveCatalog ?? (isDemoMode ? { emulators: activeEmulators, unmatchedProcesses: [], cacheHit: true, refreshInProgress: false, partialFailures: [], lastDetectedAt: new Date().toISOString() } : null),
        pendingApprovals,
        pairedClients,
        bootstrapHostSession,
        submitLanPairingRequest,
        pollPairingCompletion,
        logoutSession,
        toggleLanMode,
        generatePairingCode,
        cancelPairingCode,
        decideApproval,
        revokePairedClient,
        refreshEmulators,
        controlEmulator,
        optimizationProfiles,
        optimizationStatus,
        boosterStatus,
        toggleBooster,
        liveBackups,
        configDocuments,
        loadEmulatorConfig,
        refreshOptimizationState,
        previewOptimization,
        applyOptimization,
        rollbackOptimization,
        createLiveBackup,
        restoreLiveBackup,
        deleteLiveBackup,
        protocolCompatible,
        liveLicenseStatus,
        updateStatus,
        activateLiveLicense,
        syncLiveLicense,
        deactivateLiveLicense,
        checkAgentUpdates,
        agentConnectedPreview: connectionState === 'connected_ws' || connectionState === 'connected_polling' || isDemoMode,
        setAgentConnectedPreview: (c) => (c ? void reconnectAgent() : enterOfflineDemoMode()),
        hostSnapshot,
        telemetrySeries,
        emulators: demoEmulators,
        profiles,
        gamingPresets,
        backups,
        networkInterfaces: legacyNetworkInterfaces,
        licenseInfo: liveLicenseStatus
          ? {
              status: liveLicenseStatus.status,
              maskedKey: liveLicenseStatus.maskedKey,
              planName: liveLicenseStatus.planName,
              deviceId: liveLicenseStatus.deviceId,
              expiresAt: liveLicenseStatus.expiresAt,
              leaseExpiresAt: liveLicenseStatus.leaseExpiresAt,
              lastVerifiedAt: liveLicenseStatus.lastVerifiedAt,
            }
          : isDemoMode && import.meta.env.DEV
            ? DEMO_LICENSE_INFO
            : {
                status: 'unlicensed',
                maskedKey: null,
                planName: null,
                deviceId: null,
                expiresAt: null,
                leaseExpiresAt: null,
                lastVerifiedAt: null,
              },
        settings: {
          ...settings,
          lanRemoteEnabled: networkStatus?.lanEnabled ?? false,
          agentVersion: agentVersion?.agentVersion ?? settings.agentVersion,
          port: networkStatus?.port ?? settings.port,
        },
        activity,
        simulateEmulatorAction: () => undefined,
        simulateApplySettings,
        simulateCreateBackup,
        simulateRestoreBackup,
        updateSettingsDemo,
      }}
    >
      {children}
    </LocalDemoCtx.Provider>
  );
}

export function useLocalDemo() {
  const ctx = React.useContext(LocalDemoCtx);
  if (!ctx) throw new Error('useLocalDemo must be used within LocalDemoProvider');
  return ctx;
}
