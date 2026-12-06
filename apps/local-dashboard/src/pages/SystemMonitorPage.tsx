import * as React from 'react';
import { Activity, Search } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Card, Input } from '@/components/ui/ui-kit';
import { formatDateTime, formatMbToGb } from '@/lib/utils';

export function SystemMonitorPage() {
  const { liveTelemetry, telemetrySeries, liveCatalog, optimizationStatus, settings } = useLocalDemo();
  const [procQuery, setProcQuery] = React.useState('');

  const strokeWidth = settings.highContrastCharts ? 3 : 2;
  const gridStroke = settings.highContrastCharts ? '#334263' : '#253047';

  const allProcesses = React.useMemo(() => {
    const matched = (liveCatalog?.emulators ?? []).flatMap((e) =>
      e.processes.map((p) => ({
        emulatorName: e.displayName,
        ...p,
      })),
    );
    const unmatched = (liveCatalog?.unmatchedProcesses ?? []).map((p) => ({
      emulatorName: 'Unclassified HD-Player.exe',
      ...p,
    }));
    return [...matched, ...unmatched].filter(
      (p) =>
        p.emulatorName.toLowerCase().includes(procQuery.toLowerCase()) ||
        String(p.processId).includes(procQuery) ||
        p.executablePath.toLowerCase().includes(procQuery.toLowerCase()),
    );
  }, [liveCatalog, procQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            Live System Telemetry &amp; Process Monitor
          </h2>
          <p className="text-sm text-text-secondary">
            Real-time host CPU/RAM WebSocket stream and verified HD-Player.exe process inventory.
          </p>
        </div>
        <Badge variant="success">Live Telemetry</Badge>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="min-w-0 p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">CPU Usage (%)</h3>
              <p className="text-xs text-text-secondary">
                {liveTelemetry ? `Current: ${liveTelemetry.cpuPercent}%` : 'Sampling…'}
              </p>
            </div>
            <Badge variant="primary">CPU</Badge>
          </div>
          <div className="h-48 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={telemetrySeries}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" />
                <XAxis dataKey="time" stroke="#64748B" fontSize={10} />
                <YAxis stroke="#64748B" fontSize={10} domain={[0, 100]} unit="%" />
                <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#253047', fontSize: '12px' }} />
                <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#7C3AED" strokeWidth={strokeWidth} fill="#7C3AED" fillOpacity={0.22} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="min-w-0 p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">RAM Usage (%)</h3>
              <p className="text-xs text-text-secondary">
                {liveTelemetry
                  ? `${formatMbToGb(liveTelemetry.ramUsedMb)} / ${formatMbToGb(liveTelemetry.ramTotalMb)} (${formatMbToGb(liveTelemetry.ramAvailableMb)} Free)`
                  : 'Sampling…'}
              </p>
            </div>
            <Badge variant="success">RAM</Badge>
          </div>
          <div className="h-48 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={telemetrySeries}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" />
                <XAxis dataKey="time" stroke="#64748B" fontSize={10} />
                <YAxis stroke="#64748B" fontSize={10} domain={[0, 100]} unit="%" />
                <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#253047', fontSize: '12px' }} />
                <Area type="monotone" dataKey="ram" name="RAM %" stroke="#22C55E" strokeWidth={strokeWidth} fill="#22C55E" fillOpacity={0.2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="flex min-w-0 flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">GPU Telemetry</h3>
              <p className="text-xs text-warning">Unavailable (Hardware/PDH Pending)</p>
            </div>
            <Badge variant="warning">GPU</Badge>
          </div>
          <div className="flex h-48 items-center justify-center rounded-lg border border-border bg-canvas-elevated p-4 text-center text-xs text-text-muted">
            GPU utilization and VRAM metrics are intentionally disabled rather than emitting synthetic values.
          </div>
        </Card>
      </div>

      <Card className="min-w-0 p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-white">
              <Activity className="h-4 w-4 text-secondary" />
              Combined Live Trace (Last {telemetrySeries.length} samples)
            </h3>
            <p className="text-xs text-text-secondary">CPU % and RAM % over authenticated WebSocket</p>
          </div>
          <Badge variant="secondary">Real-Time</Badge>
        </div>

        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={telemetrySeries}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" />
              <XAxis dataKey="time" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} unit="%" />
              <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#253047', fontSize: '12px' }} />
              <Line type="monotone" dataKey="cpu" name="CPU %" stroke="#7C3AED" strokeWidth={strokeWidth} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="ram" name="RAM %" stroke="#22C55E" strokeWidth={strokeWidth} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="min-w-0 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">Running HD-Player.exe Processes</h3>
            <p className="text-xs text-text-secondary">Associated strictly by canonical executable path</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
            <Input
              value={procQuery}
              onChange={(e) => setProcQuery(e.target.value)}
              placeholder="Filter PID, product, or path..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-canvas-elevated uppercase text-text-secondary">
                <th className="px-4 py-3">Classification</th>
                <th className="px-4 py-3">PID</th>
                <th className="px-4 py-3">Executable Path</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">Session</th>
              </tr>
            </thead>
            <tbody>
              {allProcesses.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-text-secondary">
                    No running HD-Player.exe processes detected.
                  </td>
                </tr>
              ) : (
                allProcesses.map((proc) => (
                  <tr key={proc.processId} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3 font-medium text-white">
                      {proc.emulatorName}{' '}
                      <Badge variant={proc.productType === 'unknown' ? 'warning' : 'secondary'}>
                        {proc.productType}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-text-primary">{proc.processId}</td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-text-secondary" title={proc.executablePath}>
                      {proc.executablePath || '(Access Denied / Exited)'}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">
                      {proc.startTime ? formatDateTime(proc.startTime) : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-text-secondary">{proc.sessionId}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Conservative System Optimization Readiness & Recommendations */}
      {optimizationStatus ? (
        <Card className="min-w-0 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">Conservative Windows System Readiness</h3>
              <p className="text-xs text-text-secondary">
                Recommendations only — Windows services, Defender, and background apps are never modified automatically.
              </p>
            </div>
            <Badge
              variant={
                optimizationStatus.readinessStatus === 'ready'
                  ? 'success'
                  : optimizationStatus.readinessStatus === 'caution'
                    ? 'warning'
                    : 'danger'
              }
            >
              Status: {optimizationStatus.readinessStatus}
            </Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {optimizationStatus.recommendations.map((rec) => (
              <div
                key={rec.id}
                className="rounded-xl border border-border bg-canvas-elevated p-4 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{rec.title}</span>
                  <Badge variant={rec.severity === 'warning' ? 'warning' : 'secondary'}>
                    {rec.severity}
                  </Badge>
                </div>
                <p className="mt-1 text-text-secondary">{rec.detail}</p>
                <p className="mt-2 text-secondary">{rec.suggestedUserAction}</p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
