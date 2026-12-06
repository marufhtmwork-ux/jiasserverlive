import type {
  ConfigBackupDto,
  EmulatorInstallationDto,
  HostTelemetrySnapshot,
  LanNetworkInterfaceDto,
  LocalActivityItemDto,
  LocalAgentSettingsDto,
  LocalLicenseInfoDto,
  OptimizationProfileDto,
  PairedClientDto,
} from '@jiass/contracts';

export interface TelemetryPoint {
  time: string;
  cpu: number;
  ram: number;
  gpu: number;
}

export const DEMO_HOST_SNAPSHOT: HostTelemetrySnapshot = {
  cpuPercent: 36,
  ramUsedMb: 12698,
  ramTotalMb: 32768,
  gpuPercent: 42,
  gpuVramUsedMb: 3180,
  gpuVramTotalMb: 8192,
  timestamp: '2026-12-03T06:00:00Z',
  isDemoData: true,
};

export const DEMO_TELEMETRY_SERIES: TelemetryPoint[] = [
  { time: '05:50', cpu: 24, ram: 35, gpu: 28 },
  { time: '05:51', cpu: 29, ram: 36, gpu: 31 },
  { time: '05:52', cpu: 33, ram: 37, gpu: 38 },
  { time: '05:53', cpu: 31, ram: 38, gpu: 35 },
  { time: '05:54', cpu: 38, ram: 39, gpu: 45 },
  { time: '05:55', cpu: 41, ram: 39, gpu: 47 },
  { time: '05:56', cpu: 37, ram: 38, gpu: 40 },
  { time: '05:57', cpu: 35, ram: 38, gpu: 39 },
  { time: '05:58', cpu: 39, ram: 39, gpu: 44 },
  { time: '05:59', cpu: 36, ram: 39, gpu: 42 },
];

export const DEMO_EMULATORS: EmulatorInstallationDto[] = [
  {
    adapterId: 'bluestacks',
    displayName: 'BlueStacks 5',
    processName: 'HD-Player.exe',
    isInstalled: true,
    version: '5.21.510 (Demo)',
    installPath: 'C:\\Program Files\\BlueStacks_nxt\\HD-Player.exe',
    capabilities: {
      supportsFpsConfig: true,
      supportsResolutionConfig: true,
      supportsCpuRamConfig: true,
      minCpuCores: 1,
      maxCpuCores: 8,
      minRamMb: 1024,
      maxRamMb: 12288,
      minFps: 30,
      maxFps: 240,
    },
    instances: [
      {
        adapterId: 'bluestacks',
        instanceId: 'Pie64',
        displayName: 'Pie 64-bit (Main)',
        androidVersion: 'Android 9 Pie',
        status: 'running',
        pid: 14820,
        cpuPercent: 18.4,
        ramMb: 2840,
        uptimeSeconds: 4920,
        settings: {
          cpuCores: 4,
          ramMb: 4096,
          fpsTarget: 120,
          resolutionWidth: 1920,
          resolutionHeight: 1080,
          dpi: 240,
          graphicsRenderer: 'DirectX',
          astcTextureMode: 'Hardware',
        },
      },
      {
        adapterId: 'bluestacks',
        instanceId: 'Android11',
        displayName: 'Android 11 Secondary',
        androidVersion: 'Android 11',
        status: 'stopped',
        pid: null,
        cpuPercent: 0,
        ramMb: 0,
        uptimeSeconds: 0,
        settings: {
          cpuCores: 2,
          ramMb: 2048,
          fpsTarget: 60,
          resolutionWidth: 1280,
          resolutionHeight: 720,
          dpi: 240,
          graphicsRenderer: 'OpenGL',
          astcTextureMode: 'Software',
        },
      },
    ],
  },
  {
    adapterId: 'msi',
    displayName: 'MSI App Player',
    processName: 'HD-Player.exe',
    isInstalled: true,
    version: '5.12.120 (Demo)',
    installPath: 'C:\\Program Files\\BlueStacks_msi5\\HD-Player.exe',
    capabilities: {
      supportsFpsConfig: true,
      supportsResolutionConfig: true,
      supportsCpuRamConfig: true,
      minCpuCores: 1,
      maxCpuCores: 8,
      minRamMb: 1024,
      maxRamMb: 8192,
      minFps: 30,
      maxFps: 240,
    },
    instances: [
      {
        adapterId: 'msi',
        instanceId: 'Nougat32',
        displayName: 'MSI Shooter Instance',
        androidVersion: 'Android 7.1 (32-bit)',
        status: 'stopped',
        pid: null,
        cpuPercent: 0,
        ramMb: 0,
        uptimeSeconds: 0,
        settings: {
          cpuCores: 4,
          ramMb: 4096,
          fpsTarget: 90,
          resolutionWidth: 1600,
          resolutionHeight: 900,
          dpi: 240,
          graphicsRenderer: 'OpenGL',
          astcTextureMode: 'Hardware',
        },
      },
    ],
  },
];

export const DEMO_PROFILES: OptimizationProfileDto[] = [
  {
    id: 'prof_balanced',
    tier: 'balanced',
    name: 'Balanced Profile',
    tagline: 'Daily stability & moderate thermals',
    description: 'Smooth 60 FPS with conservative memory footprint while keeping background Windows apps snappy.',
    recommendedFor: ['Single-instance casual play', 'Streaming + emulator multitasking'],
    targetSettings: {
      cpuCores: 4,
      ramMb: 4096,
      fpsTarget: 60,
      resolutionWidth: 1600,
      resolutionHeight: 900,
      dpi: 240,
      graphicsRenderer: 'DirectX',
      astcTextureMode: 'Hardware',
    },
    estimatedRamImpact: '~4.0 GB per active instance',
    requiresRestart: true,
  },
  {
    id: 'prof_performance',
    tier: 'performance',
    name: 'Performance Profile',
    tagline: 'High throughput & faster asset streaming',
    description: 'Raises frame ceiling to 90 FPS and prioritizes hardware ASTC decoding for smoother frame pacing.',
    recommendedFor: ['RPGs & open-world titles', '60-90 FPS sustained sessions'],
    targetSettings: {
      cpuCores: 4,
      ramMb: 6144,
      fpsTarget: 90,
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      dpi: 240,
      graphicsRenderer: 'OpenGL',
      astcTextureMode: 'Hardware',
    },
    estimatedRamImpact: '~6.0 GB per active instance',
    requiresRestart: true,
  },
  {
    id: 'prof_gaming',
    tier: 'gaming',
    name: 'Gaming Profile',
    tagline: 'Competitive 120 FPS & low input latency',
    description: 'Maximizes supported CPU/RAM ceilings, targets 120 FPS, and tunes display pipeline for competitive shooters.',
    recommendedFor: ['FPS / Battle Royale titles', 'High-refresh gaming monitors'],
    targetSettings: {
      cpuCores: 6,
      ramMb: 8192,
      fpsTarget: 120,
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      dpi: 320,
      graphicsRenderer: 'DirectX',
      astcTextureMode: 'Hardware',
    },
    estimatedRamImpact: '~8.0 GB per active instance',
    requiresRestart: true,
  },
];

export interface ExtendedGamingPreset {
  id: string;
  name: string;
  genre: 'FPS / Battle Royale' | 'MOBA' | 'Multi-Instance' | 'RPG';
  adapterSupport: string[];
  fps: number;
  resolution: string;
  cores: number;
  ramMb: number;
  notes: string;
}

export const DEMO_GAMING_PRESETS: ExtendedGamingPreset[] = [
  {
    id: 'gp_fps_120',
    name: 'Competitive 120 FPS Shooter',
    genre: 'FPS / Battle Royale',
    adapterSupport: ['BlueStacks 5', 'MSI App Player'],
    fps: 120,
    resolution: '1920x1080',
    cores: 6,
    ramMb: 8192,
    notes: 'High frame target with hardware ASTC texture caching (Demo preset).',
  },
  {
    id: 'gp_moba_low',
    name: 'MOBA Low-Jitter 90 FPS',
    genre: 'MOBA',
    adapterSupport: ['BlueStacks 5', 'MSI App Player'],
    fps: 90,
    resolution: '1600x900',
    cores: 4,
    ramMb: 4096,
    notes: 'Balances frame consistency and reduced thermal spikes.',
  },
  {
    id: 'gp_multi_eco',
    name: 'Multi-Instance Eco Saver',
    genre: 'Multi-Instance',
    adapterSupport: ['BlueStacks 5'],
    fps: 30,
    resolution: '1280x720',
    cores: 2,
    ramMb: 2048,
    notes: 'Caps FPS and memory per instance for running simultaneous windows safely.',
  },
];

export const DEMO_BACKUPS: ConfigBackupDto[] = [
  {
    backupId: 'bkp_20261203_01',
    adapterId: 'bluestacks',
    instanceId: 'Pie64',
    reason: 'pre_optimization',
    sha256: '8f3c92b01a4d7e88d3110e9a5442b81f70a1c39e1120demo',
    createdAt: '2026-12-03T04:42:00Z',
    restoredAt: null,
    summary: '4 Cores / 4096 MB / 120 FPS / 1920x1080 (DEMO)',
  },
  {
    backupId: 'bkp_20261201_02',
    adapterId: 'msi',
    instanceId: 'Nougat32',
    reason: 'manual',
    sha256: '4b19ea7120cc98f32011a4887e1b20c8d541990f7712demo',
    createdAt: '2026-12-01T19:15:00Z',
    restoredAt: null,
    summary: '4 Cores / 4096 MB / 90 FPS / 1600x900 (DEMO)',
  },
];

export const DEMO_NETWORK_INTERFACES: LanNetworkInterfaceDto[] = [
  {
    interfaceName: 'Wi-Fi (Placeholder NIC)',
    ipAddress: '192.168.1.105',
    lanUrl: 'http://192.168.1.105:4545',
    isPrimary: true,
    networkProfile: 'Private',
  },
  {
    interfaceName: 'Loopback (Host Only)',
    ipAddress: '127.0.0.1',
    lanUrl: 'http://127.0.0.1:4545',
    isPrimary: false,
    networkProfile: 'Private',
  },
];

export const DEMO_PAIRED_CLIENTS: PairedClientDto[] = [
  {
    clientId: 'cli_host_01',
    deviceLabel: 'Host PC Browser',
    clientType: 'host',
    browserSummary: 'Edge 145 on Windows 11',
    ipAddress: '127.0.0.1',
    pairedAt: '2026-12-03T04:00:00Z',
    lastSeenAt: '2026-12-03T06:00:00Z',
    isCurrent: true,
  },
  {
    clientId: 'cli_mob_02',
    deviceLabel: 'iPhone 16 Pro (Wi-Fi)',
    clientType: 'mobile',
    browserSummary: 'Mobile Safari on iOS 19',
    ipAddress: '192.168.1.118',
    pairedAt: '2026-12-02T20:10:00Z',
    lastSeenAt: '2026-12-03T05:54:00Z',
    isCurrent: false,
  },
  {
    clientId: 'cli_lap_03',
    deviceLabel: 'Desk Laptop (LAN)',
    clientType: 'laptop',
    browserSummary: 'Chrome on Windows 11',
    ipAddress: '192.168.1.124',
    pairedAt: '2026-12-01T14:20:00Z',
    lastSeenAt: '2026-12-02T23:11:00Z',
    isCurrent: false,
  },
];

export const DEMO_LICENSE_INFO: LocalLicenseInfoDto = {
  status: 'active',
  maskedKey: 'JIASS-••••-••••-8F3A',
  planName: 'Pro (Demo)',
  deviceId: 'dev_demo_01',
  expiresAt: '2026-12-15T00:00:00Z',
  leaseExpiresAt: '2026-12-05T06:00:00Z',
  lastVerifiedAt: '2026-12-03T05:45:00Z',
};

export const DEMO_AGENT_SETTINGS: LocalAgentSettingsDto = {
  port: 4545,
  lanRemoteEnabled: true,
  autoRestrictPublicWifi: true,
  autoBackupBeforeOptimize: true,
  monitoringIntervalSeconds: 1,
  compactDensity: false,
  highContrastCharts: true,
  launchWithWindows: true,
  openBrowserOnLogin: false,
  agentVersion: '1.0.0-preview (Not Installed)',
  serviceName: 'JiassAgentService',
  localDbPath: 'C:\\ProgramData\\JIASS\\Agent\\agent.db',
};

export const DEMO_ACTIVITY: LocalActivityItemDto[] = [
  {
    id: 'act_01',
    category: 'emulator',
    title: 'BlueStacks Pie64 running (DEMO)',
    detail: 'Detected HD-Player.exe PID 14820 via BlueStacksAdapter',
    status: 'success',
    timestamp: '2026-12-03T05:58:00Z',
  },
  {
    id: 'act_02',
    category: 'backup',
    title: 'Snapshot created before optimization (DEMO)',
    detail: 'Saved SHA-256 backup bkp_20261203_01 for Pie64',
    status: 'info',
    timestamp: '2026-12-03T04:42:00Z',
  },
  {
    id: 'act_03',
    category: 'pairing',
    title: 'LAN Mobile paired (DEMO)',
    detail: 'iPhone 16 Pro authenticated via 6-digit OTP',
    status: 'info',
    timestamp: '2026-12-02T20:10:00Z',
  },
];
