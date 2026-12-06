import * as React from 'react';
import {
  Check,
  Cpu,
  Flame,
  History,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  ConfigurationBackupDto,
  OptimizationPreviewDto,
  OptimizationProfileSpecDto,
} from '@jiass/contracts';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card, ConfirmDialog, Select } from '@/components/ui/ui-kit';
import { formatDateTime } from '@/lib/utils';

export function PerformanceOptimizerPage() {
  const {
    session,
    liveCatalog,
    optimizationProfiles,
    optimizationStatus,
    liveBackups,
    configDocuments,
    loadEmulatorConfig,
    previewOptimization,
    applyOptimization,
    rollbackOptimization,
    createLiveBackup,
    restoreLiveBackup,
    deleteLiveBackup,
    setActivePage,
  } = useLocalDemo();

  const emulators = React.useMemo(() => liveCatalog?.emulators ?? [], [liveCatalog?.emulators]);
  const isHost = Boolean(session?.canControlProcesses && session.clientType === 'host');

  const [selectedEmulatorId, setSelectedEmulatorId] = React.useState(emulators[0]?.emulatorId ?? '');
  const [selectedInstanceId, setSelectedInstanceId] = React.useState('Pie64');
  const [selectedProfileId, setSelectedProfileId] = React.useState('balanced');
  const [preview, setPreview] = React.useState<OptimizationPreviewDto | null>(null);
  const [previewBusy, setPreviewBusy] = React.useState(false);
  const [opBusy, setOpBusy] = React.useState(false);
  const [actionMessage, setActionMessage] = React.useState<{ ok: boolean; text: string } | null>(null);

  const [confirmApply, setConfirmApply] = React.useState<OptimizationProfileSpecDto | null>(null);
  const [confirmRestore, setConfirmRestore] = React.useState<ConfigurationBackupDto | null>(null);
  const [confirmRollback, setConfirmRollback] = React.useState(false);

  React.useEffect(() => {
    if (!selectedEmulatorId && emulators[0]?.emulatorId) {
      setSelectedEmulatorId(emulators[0].emulatorId);
    }
  }, [emulators, selectedEmulatorId]);

  const activeDoc = selectedEmulatorId ? configDocuments[selectedEmulatorId] : undefined;

  React.useEffect(() => {
    if (!selectedEmulatorId) return;
    void loadEmulatorConfig(selectedEmulatorId).catch(() => undefined);
  }, [loadEmulatorConfig, selectedEmulatorId]);

  React.useEffect(() => {
    const firstInstance = activeDoc?.instances[0];
    if (firstInstance && !activeDoc.instances.some((i) => i.instanceId === selectedInstanceId)) {
      setSelectedInstanceId(firstInstance.instanceId);
    }
  }, [activeDoc, selectedInstanceId]);

  React.useEffect(() => {
    if (!selectedEmulatorId || !selectedInstanceId || !selectedProfileId || selectedProfileId === 'custom') {
      setPreview(null);
      return;
    }

    let cancelled = false;
    setPreviewBusy(true);
    void previewOptimization({
      emulatorId: selectedEmulatorId,
      instanceId: selectedInstanceId,
      profileId: selectedProfileId,
    })
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      })
      .finally(() => {
        if (!cancelled) setPreviewBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [previewOptimization, selectedEmulatorId, selectedInstanceId, selectedProfileId, activeDoc?.readAt]);

  const presetProfiles = optimizationProfiles.filter((p) => p.id !== 'custom');

  const tierIcon = (tier: string) => {
    if (tier === 'balanced') return <ShieldCheck className="h-5 w-5 text-secondary" />;
    if (tier === 'performance') return <Flame className="h-5 w-5 text-warning" />;
    return <Cpu className="h-5 w-5 text-primary" />;
  };

  const handleApply = async (prof: OptimizationProfileSpecDto) => {
    if (!selectedEmulatorId || !selectedInstanceId) return;
    setOpBusy(true);
    setActionMessage(null);
    try {
      const res = await applyOptimization({
        emulatorId: selectedEmulatorId,
        instanceId: selectedInstanceId,
        profileId: prof.id,
      });
      setActionMessage({ ok: res.success, text: res.message });
    } catch (err) {
      setActionMessage({ ok: false, text: err instanceof Error ? err.message : 'Apply failed.' });
    } finally {
      setOpBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Safe Optimization Engine &amp; Backups</h2>
          <p className="text-sm text-text-secondary">
            Verified profile tuning with automatic pre-change SHA-256 backups, post-write verification, and deterministic rollback.
          </p>
        </div>

        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Select
            value={selectedEmulatorId}
            onChange={(e) => setSelectedEmulatorId(e.target.value)}
            aria-label="Select detected emulator"
            className="w-full sm:w-56"
          >
            {emulators.length === 0 ? (
              <option value="">No Emulator Detected</option>
            ) : (
              emulators.map((emu) => (
                <option key={emu.emulatorId} value={emu.emulatorId}>
                  {emu.displayName} ({emu.version ?? 'unknown'})
                </option>
              ))
            )}
          </Select>

          <Select
            value={selectedInstanceId}
            onChange={(e) => setSelectedInstanceId(e.target.value)}
            aria-label="Select emulator instance"
            className="w-full sm:w-44"
          >
            {(activeDoc?.instances ?? []).length === 0 ? (
              <option value="Pie64">No Instances</option>
            ) : (
              activeDoc!.instances.map((inst) => (
                <option key={inst.instanceId} value={inst.instanceId}>
                  {inst.displayName} ({inst.instanceId})
                </option>
              ))
            )}
          </Select>
        </div>
      </div>

      {!isHost ? (
        <Card className="border-warning/35 bg-warning/10 p-4 text-xs text-amber-100">
          Remote paired LAN clients can inspect current settings and preview diffs, while configuration writes and restores remain restricted to the Windows Host PC (`127.0.0.1`).
        </Card>
      ) : null}

      {actionMessage ? (
        <Card
          className={`p-4 text-xs ${actionMessage.ok
            ? 'border-success/40 bg-success/10 text-emerald-100'
            : 'border-danger/40 bg-danger/10 text-red-200'
            }`}
        >
          {actionMessage.text}
        </Card>
      ) : null}

      {activeDoc && !activeDoc.isSupportedVersion ? (
        <Card className="border-danger/40 bg-danger/10 p-4 text-xs text-red-200">
          {activeDoc.unsupportedReason}
        </Card>
      ) : null}

      {/* Predefined Adaptive Profiles */}
      <div className="grid gap-5 lg:grid-cols-3">
        {presetProfiles.map((prof) => {
          const selected = prof.id === selectedProfileId;
          return (
            <Card
              key={prof.id}
              className={`flex flex-col justify-between p-5 transition-all ${selected ? 'border-primary/80 shadow-glow-primary' : 'hover:border-border-strong'
                }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {tierIcon(prof.tier)}
                    <div>
                      <h3 className="text-base font-bold text-white">{prof.name}</h3>
                      <p className="text-xs text-text-secondary">{prof.tagline}</p>
                    </div>
                  </div>
                  {selected ? <Badge variant="primary">Selected</Badge> : null}
                </div>

                <p className="text-xs leading-relaxed text-text-secondary">{prof.description}</p>

                <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-canvas-elevated p-3 text-xs">
                  <div>
                    <span className="text-text-muted">CPU / RAM</span>
                    <p className="font-semibold text-white">
                      {prof.targetSettings.cpuCores} Cores • {prof.targetSettings.ramMb} MB
                    </p>
                  </div>
                  <div>
                    <span className="text-text-muted">FPS / Display</span>
                    <p className="font-semibold text-secondary">
                      {prof.targetSettings.fpsTarget} FPS • {prof.targetSettings.resolutionWidth}x
                      {prof.targetSettings.resolutionHeight}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-text-muted">{prof.notes}</p>
              </div>

              <div className="mt-4 flex gap-2 border-t border-border pt-4">
                <Button
                  variant={selected ? 'outline' : 'ghost'}
                  size="sm"
                  className="flex-1"
                  onClick={() => setSelectedProfileId(prof.id)}
                >
                  Preview Diff
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  disabled={!isHost || opBusy || !activeDoc?.isSupportedVersion}
                  onClick={() => {
                    setSelectedProfileId(prof.id);
                    setConfirmApply(prof);
                  }}
                >
                  Apply Profile
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Preview Diff + Backup & Restore */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">Pre-Apply Diff Preview</h3>
              <p className="text-xs text-text-secondary">
                {activeDoc?.displayName ?? 'Emulator'} ({selectedInstanceId}) → {selectedProfileId}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setActivePage('configuration')}>
                <SlidersHorizontal className="h-3.5 w-3.5" /> Custom Tuning
              </Button>
              {isHost && selectedEmulatorId ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={opBusy || liveBackups.length === 0}
                  onClick={() => setConfirmRollback(true)}
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Rollback Last
                </Button>
              ) : null}
            </div>
          </div>

          {preview?.blockedReason ? (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-amber-100">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>{preview.blockedReason}</span>
            </div>
          ) : null}

          <div className="mt-4 space-y-2 text-xs">
            {previewBusy ? (
              <p className="text-text-muted">Computing configuration diff…</p>
            ) : !preview || preview.changes.length === 0 ? (
              <p className="text-text-muted">Select a detected v5.x emulator to inspect live setting diffs.</p>
            ) : (
              preview.changes.map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas-elevated px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-text-secondary">{row.label}</span>
                    {!row.supported ? <Badge variant="danger">Unsupported</Badge> : null}
                  </div>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-text-muted">{row.beforeValue}</span>
                    <span className="text-text-muted">→</span>
                    <span className={row.changed ? 'font-semibold text-secondary' : 'text-white'}>
                      {row.afterValue}
                    </span>
                  </div>
                </div>
              ))
            )}

            <div className="flex items-center gap-2 pt-2 text-emerald-300">
              <Check className="h-4 w-4 text-success" />
              <span>Automatic SHA-256 backup + post-write verification + automatic rollback enabled.</span>
            </div>
          </div>
        </Card>

        <Card className="p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">Configuration Backups</h3>
              <p className="text-xs text-text-secondary">SHA-256 integrity-verified `.conf` snapshots</p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={!isHost || opBusy || !selectedEmulatorId || !activeDoc?.configFileExists}
              onClick={() => void createLiveBackup(selectedEmulatorId, selectedInstanceId)}
            >
              <Save className="h-3.5 w-3.5" />
              Backup Now
            </Button>
          </div>

          <div className="mt-4 max-h-96 space-y-2.5 overflow-y-auto pr-1">
            {liveBackups.length === 0 ? (
              <p className="text-xs text-text-muted">No backups stored yet. A backup is created automatically before optimization.</p>
            ) : (
              liveBackups.map((bkp) => (
                <div
                  key={bkp.backupId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas-elevated p-3.5 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">
                        {bkp.emulatorDisplayName} / {bkp.instanceId}
                      </span>
                      <Badge variant={bkp.reason === 'pre_optimization' ? 'primary' : 'default'}>
                        {bkp.reason}
                      </Badge>
                      <Badge variant={bkp.integrityVerified ? 'success' : 'danger'}>
                        {bkp.integrityVerified ? 'SHA-256 OK' : 'Corrupt'}
                      </Badge>
                    </div>
                    <p className="text-text-secondary">{bkp.notes}</p>
                    <p className="truncate font-mono text-[11px] text-text-muted">
                      {formatDateTime(bkp.createdAt)} • {bkp.sha256.slice(0, 16)}…
                    </p>
                  </div>
                  {isHost ? (
                    <div className="flex gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={opBusy || !bkp.integrityVerified}
                        onClick={() => setConfirmRestore(bkp)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={opBusy}
                        onClick={() => void deleteLiveBackup(bkp.backupId)}
                        aria-label={`Delete backup ${bkp.backupId}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-danger" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Optimization History */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-white">
              <History className="h-4 w-4 text-secondary" />
              Optimization &amp; Rollback History
            </h3>
            <p className="text-xs text-text-secondary">Recorded configuration changes, backups, and automatic rollbacks</p>
          </div>
        </div>
        {(optimizationStatus?.recentHistory ?? []).length === 0 ? (
          <p className="text-xs text-text-muted">No optimization operations recorded yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {optimizationStatus!.recentHistory.map((h) => (
              <div
                key={h.operationId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas-elevated px-4 py-3"
              >
                <div>
                  <p className="font-semibold text-white">{h.summary}</p>
                  <p className="font-mono text-[11px] text-text-muted">
                    {h.operationId} • {h.productType} ({h.instanceId})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      h.status === 'succeeded' ? 'success' : h.status === 'rolled_back' ? 'warning' : 'danger'
                    }
                  >
                    {h.status}
                  </Badge>
                  <span className="text-text-muted">{formatDateTime(h.timestamp)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(confirmApply)}
        onClose={() => setConfirmApply(null)}
        onConfirm={() => {
          if (confirmApply) void handleApply(confirmApply);
        }}
        variant="primary"
        title={`Apply ${confirmApply?.name ?? ''} to ${selectedInstanceId}?`}
        description="Creates an automatic SHA-256 backup first, writes verified bluestacks.conf keys, verifies the saved file, and automatically rolls back if verification fails. Emulator must be stopped first."
        confirmLabel="Backup & Apply"
      />

      <ConfirmDialog
        open={Boolean(confirmRestore)}
        onClose={() => setConfirmRestore(null)}
        onConfirm={() => {
          if (confirmRestore) void restoreLiveBackup(confirmRestore.backupId);
        }}
        title={`Restore Backup ${confirmRestore?.backupId ?? ''}?`}
        description="Verifies SHA-256 checksum integrity and restores bluestacks.conf atomically."
        confirmLabel="Confirm Restore"
      />

      <ConfirmDialog
        open={confirmRollback}
        onClose={() => setConfirmRollback(false)}
        onConfirm={() => {
          if (selectedEmulatorId) void rollbackOptimization(selectedEmulatorId);
        }}
        title="Roll back to last pre-optimization backup?"
        description="Reverts bluestacks.conf to the most recent verified pre-optimization snapshot."
        confirmLabel="Confirm Rollback"
      />
    </div>
  );
}
