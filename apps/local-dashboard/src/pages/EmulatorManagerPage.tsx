import * as React from 'react';
import { Play, RefreshCw, RotateCw, ShieldAlert, Square } from 'lucide-react';
import type { DetectedEmulatorDto } from '@jiass/contracts';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card, ConfirmDialog } from '@/components/ui/ui-kit';
import { formatDateTime } from '@/lib/utils';

function EmulatorCard({ emu }: { emu: DetectedEmulatorDto }) {
  const { session, controlEmulator } = useLocalDemo();
  const [confirmAction, setConfirmAction] = React.useState<'shutdown' | 'restart' | null>(null);
  const [busy, setBusy] = React.useState(false);

  const isHost = Boolean(session?.canControlProcesses && session.clientType === 'host');
  const isRunning = emu.runningStatus === 'running';

  const runAction = async (action: 'start' | 'shutdown' | 'restart') => {
    setBusy(true);
    try {
      await controlEmulator(emu.emulatorId, action);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col justify-between p-5 sm:p-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-white">{emu.displayName}</h3>
              <Badge variant={emu.productType === 'bluestacks' ? 'primary' : 'secondary'}>
                {emu.productType === 'bluestacks' ? 'BlueStacksDetectionAdapter' : 'MsiAppPlayerDetectionAdapter'}
              </Badge>
            </div>
            <p className="mt-1 font-mono text-xs text-text-secondary">
              ID: {emu.emulatorId} • Version: {emu.version ?? 'Unknown'}
            </p>
          </div>
          <Badge variant={emu.confidence === 'high' ? 'success' : 'warning'}>
            Confidence: {emu.confidence} ({emu.confidenceScore}%)
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-border bg-canvas-elevated p-3">
            <p className="text-text-muted">Detection Status</p>
            <p className="mt-1 font-semibold text-white">{emu.detectionStatus}</p>
          </div>
          <div className="rounded-lg border border-border bg-canvas-elevated p-3">
            <p className="text-text-muted">Publisher</p>
            <p className="mt-1 truncate text-white">{emu.publisher ?? 'Unknown'}</p>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-canvas-elevated p-3 text-xs">
          <p className="text-text-muted">Validated Executable Path</p>
          <p className="mt-1 break-all font-mono text-text-primary">{emu.executablePath}</p>
        </div>

        <div className="space-y-1.5 text-xs">
          <p className="font-medium text-text-secondary">Detection Evidence ({emu.evidence.length})</p>
          <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-border bg-surface/50 p-2.5">
            {emu.evidence.map((ev, idx) => (
              <div key={`${ev.source}-${idx}`} className="flex items-start justify-between gap-2 text-[11px]">
                <span className="text-text-secondary">
                  <strong className="text-text-primary">{ev.source}:</strong> {ev.detail}
                </span>
                <span className="shrink-0 font-mono text-secondary">+{ev.weight}</span>
              </div>
            ))}
          </div>
        </div>

        {emu.processes.length > 0 ? (
          <div className="rounded-lg border border-success/35 bg-success/10 p-3 text-xs">
            <p className="font-semibold text-emerald-200">
              Active HD-Player.exe Processes ({emu.processes.length})
            </p>
            {emu.processes.map((p) => (
              <p key={p.processId} className="mt-1 font-mono text-emerald-100">
                PID {p.processId} • Session {p.sessionId} • Started{' '}
                {p.startTime ? formatDateTime(p.startTime) : '—'}
              </p>
            ))}
          </div>
        ) : null}

        {!isHost ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 p-3 text-xs text-amber-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>
              Remote LAN clients are read-only for emulator process actions until the interactive user-session helper is verified.
            </span>
          </div>
        ) : !emu.capabilities.supportsStart && emu.capabilities.startBlockedReason ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 p-3 text-xs text-amber-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>{emu.capabilities.startBlockedReason}</span>
          </div>
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap gap-2.5 border-t border-border pt-4">
        <Button
          variant="primary"
          disabled={busy || !isHost || !emu.capabilities.supportsStart || isRunning}
          onClick={() => void runAction('start')}
        >
          <Play className="h-4 w-4" />
          Start
        </Button>

        <Button
          variant="secondary"
          disabled={busy || !isHost || !emu.capabilities.supportsRestart}
          onClick={() => setConfirmAction('restart')}
        >
          <RotateCw className="h-4 w-4" />
          Restart
        </Button>

        <Button
          variant="danger"
          disabled={busy || !isHost || !emu.capabilities.supportsGracefulShutdown || !isRunning}
          onClick={() => setConfirmAction('shutdown')}
        >
          <Square className="h-3.5 w-3.5" />
          Graceful Shutdown
        </Button>
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction) {
            void runAction(confirmAction);
          }
        }}
        variant={confirmAction === 'shutdown' ? 'danger' : 'primary'}
        title={
          confirmAction === 'shutdown'
            ? `Gracefully shut down ${emu.displayName}?`
            : `Restart ${emu.displayName}?`
        }
        description="Requests graceful WM_CLOSE shutdown on verified HD-Player.exe process(es) without force-killing."
        confirmLabel={confirmAction === 'shutdown' ? 'Confirm Shutdown' : 'Confirm Restart'}
      />
    </Card>
  );
}

export function EmulatorManagerPage() {
  const { liveCatalog, refreshEmulators } = useLocalDemo();
  const [refreshing, setRefreshing] = React.useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshEmulators();
    } finally {
      setRefreshing(false);
    }
  };

  const emulators = liveCatalog?.emulators ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Detected Emulators &amp; Process Control</h2>
          <p className="text-sm text-text-secondary">
            Live disambiguated BlueStacks and MSI App Player detections (`Phase 4 + Phase 5 Auth`).
          </p>
        </div>
        <Button variant="outline" disabled={refreshing} onClick={() => void handleRefresh()}>
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh Detection
        </Button>
      </div>

      {liveCatalog?.partialFailures.length ? (
        <Card className="border-warning/40 bg-warning/10 p-4 text-xs text-amber-100">
          {liveCatalog.partialFailures.join(' • ')}
        </Card>
      ) : null}

      {emulators.length === 0 ? (
        <Card className="p-8 text-center text-sm text-text-secondary">
          No BlueStacks or MSI App Player installations were detected on this Windows PC.
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          {emulators.map((emu) => (
            <EmulatorCard key={emu.emulatorId} emu={emu} />
          ))}
        </div>
      )}
    </div>
  );
}
