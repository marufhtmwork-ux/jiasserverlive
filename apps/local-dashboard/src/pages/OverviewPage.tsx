import { Activity, Cpu, HardDrive, Layers, Monitor, Wifi, WifiOff } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card } from '@/components/ui/ui-kit';
import { formatDateTime, formatMbToGb, formatUptime } from '@/lib/utils';

export function OverviewPage() {
  const {
    connectionState,
    isDemoMode,
    agentStatus,
    liveTelemetry,
    telemetrySeries,
    liveCatalog,
    networkStatus,
    activity,
    settings,
    setActivePage,
  } = useLocalDemo();

  const strokeWidth = settings.highContrastCharts ? 3 : 2;
  const connected = connectionState === 'connected_ws' || connectionState === 'connected_polling';
  const emulators = liveCatalog?.emulators ?? [];
  const runningEmulators = emulators.filter((e) => e.runningStatus === 'running');

  const cpuPct = liveTelemetry ? liveTelemetry.cpuPercent : 0;
  const ramPct = liveTelemetry ? liveTelemetry.memoryLoadPercent : 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Agent Status</span>
            {connected ? <Wifi className="h-4 w-4 text-success" /> : <WifiOff className="h-4 w-4 text-warning" />}
          </div>
          <p className="mt-2 text-lg font-bold text-white">
            {isDemoMode
              ? 'Offline Demo Preview'
              : connectionState === 'connected_ws'
                ? 'Live Connected (WS)'
                : connected
                  ? 'Connected (HTTP)'
                  : 'Disconnected'}
          </p>
          <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
            <span>{agentStatus?.serviceName ?? 'JiassAgentService'}</span>
            <Badge variant={networkStatus?.lanEnabled ? 'secondary' : 'default'}>
              {networkStatus?.lanEnabled ? 'LAN On' : 'Loopback Only'}
            </Badge>
          </div>
          {agentStatus ? (
            <p className="mt-1 text-[11px] text-text-muted">Uptime: {formatUptime(agentStatus.uptimeSeconds)}</p>
          ) : null}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Host CPU Usage</span>
            <Cpu className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">
            {liveTelemetry ? `${cpuPct}%` : '—'}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${cpuPct}%` }} />
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Host RAM Usage</span>
            <HardDrive className="h-4 w-4 text-secondary" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">
            {liveTelemetry ? `${ramPct}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            {liveTelemetry
              ? `Used ${formatMbToGb(liveTelemetry.ramUsedMb)} • Total ${formatMbToGb(liveTelemetry.ramTotalMb)} • Free ${formatMbToGb(liveTelemetry.ramAvailableMb)}`
              : 'Waiting for telemetry sample…'}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">GPU Telemetry</span>
            <Monitor className="h-4 w-4 text-text-muted" />
          </div>
          <p className="mt-2 text-sm font-semibold text-warning">
            {liveTelemetry?.gpuSupported && liveTelemetry.gpuPercent !== null
              ? `${liveTelemetry.gpuPercent}%`
              : 'Unavailable (Phase 5)'}
          </p>
          <p className="mt-1 text-xs text-text-muted">
            GPU PDH/DXGI counters are intentionally omitted rather than simulated.
          </p>
        </Card>
      </div>

      {/* Emulator Summary + Live Chart */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="min-w-0 p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Detected Emulators</h2>
              <p className="text-xs text-text-secondary">
                Multi-evidence disambiguated HD-Player.exe status
              </p>
            </div>
            <Layers className="h-4 w-4 text-secondary" />
          </div>

          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-border bg-canvas-elevated p-3.5">
              <span className="text-xs text-text-secondary">Active Running Emulators</span>
              <Badge variant={runningEmulators.length > 0 ? 'success' : 'default'}>
                {runningEmulators.length} Running / {emulators.length} Detected
              </Badge>
            </div>

            {emulators.length === 0 ? (
              <div className="rounded-xl border border-border bg-canvas-elevated p-4 text-center text-xs text-text-secondary">
                No confirmed BlueStacks or MSI App Player installations reported yet.
              </div>
            ) : (
              emulators.map((emu) => (
                <div
                  key={emu.emulatorId}
                  className="rounded-xl border border-border bg-canvas-elevated p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">{emu.displayName}</p>
                    <Badge variant={emu.runningStatus === 'running' ? 'success' : 'default'}>
                      {emu.detectionStatus}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-text-secondary">
                    Version {emu.version ?? 'Unknown'} • Confidence: {emu.confidence} ({emu.confidenceScore}%)
                  </p>
                  {emu.processes.length > 0 ? (
                    <p className="mt-2 font-mono text-xs text-emerald-300">
                      Running PID(s): {emu.processes.map((p) => p.processId).join(', ')}
                    </p>
                  ) : null}
                </div>
              ))
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="primary" size="sm" onClick={() => setActivePage('emulators')}>
                Open Emulator Manager
              </Button>
              <Button variant="outline" size="sm" onClick={() => setActivePage('devices')}>
                LAN Pairing &amp; Devices
              </Button>
            </div>
          </div>
        </Card>

        <Card className="min-w-0 p-5 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                <Activity className="h-4 w-4 text-secondary" />
                Live Host Performance Stream
              </h2>
              <p className="text-xs text-text-secondary">
                {connectionState === 'connected_ws'
                  ? 'Streaming live CPU & RAM ticks over authenticated WebSocket'
                  : 'Waiting for WebSocket telemetry ticks…'}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setActivePage('monitor')}>
              Full System Monitor
            </Button>
          </div>

          <div className="h-64 w-full min-w-0">
            {telemetrySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-border bg-canvas-elevated text-xs text-text-muted">
                Collecting live telemetry samples from Windows Agent…
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart data={telemetrySeries}>
                  <defs>
                    <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#7C3AED" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={settings.highContrastCharts ? '#334263' : '#253047'} strokeDasharray="3 3" />
                  <XAxis dataKey="time" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111827',
                      borderColor: '#253047',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#7C3AED" fill="url(#cpuGrad)" strokeWidth={strokeWidth} isAnimationActive={false} />
                  <Area type="monotone" dataKey="ram" name="RAM %" stroke="#22C55E" fill="none" strokeWidth={strokeWidth} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* Live Session Activity */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Session Activity Feed</h2>
            <p className="text-xs text-text-secondary">Recent connection, pairing, and emulator events</p>
          </div>
          <Badge variant="secondary">Live Log</Badge>
        </div>
        {activity.length === 0 ? (
          <p className="text-xs text-text-muted">No session events recorded yet.</p>
        ) : (
          <div className="space-y-2.5">
            {activity.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas-elevated px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-white">{item.title}</p>
                  <p className="text-text-secondary">{item.detail}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      item.status === 'success' ? 'success' : item.status === 'warning' ? 'warning' : 'secondary'
                    }
                  >
                    {item.category}
                  </Badge>
                  <span className="text-text-muted">{formatDateTime(item.timestamp)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
