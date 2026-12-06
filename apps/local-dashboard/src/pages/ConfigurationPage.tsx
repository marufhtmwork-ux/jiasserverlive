import * as React from 'react';
import { Save, ShieldAlert, Zap } from 'lucide-react';
import type { OptimizationPreviewDto, OptimizationTargetSettingsDto } from '@jiass/contracts';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card, Modal, Select } from '@/components/ui/ui-kit';

const RESOLUTION_OPTIONS = [
  { label: '1280 × 720 (HD)', width: 1280, height: 720 },
  { label: '1600 × 900 (HD+)', width: 1600, height: 900 },
  { label: '1920 × 1080 (Full HD)', width: 1920, height: 1080 },
  { label: '2560 × 1440 (QHD)', width: 2560, height: 1440 },
];

export function ConfigurationPage() {
  const {
    session,
    liveCatalog,
    configDocuments,
    boosterStatus,
    toggleBooster,
    loadEmulatorConfig,
    previewOptimization,
    applyOptimization,
  } = useLocalDemo();

  const emulators = React.useMemo(() => liveCatalog?.emulators ?? [], [liveCatalog?.emulators]);
  const isHost = Boolean(session?.canControlProcesses);

  const [selectedEmulatorId, setSelectedEmulatorId] = React.useState(emulators[0]?.emulatorId ?? '');
  const [selectedInstanceId, setSelectedInstanceId] = React.useState('Pie64');
  const [draft, setDraft] = React.useState<OptimizationTargetSettingsDto>({
    cpuCores: 4,
    ramMb: 4096,
    fpsTarget: 60,
    resolutionWidth: 1600,
    resolutionHeight: 900,
    dpi: 240,
    graphicsRenderer: 'OpenGL',
    vsyncEnabled: false,
    astcTextureMode: 'Software',
  });
  const [preview, setPreview] = React.useState<OptimizationPreviewDto | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [boosterBusy, setBoosterBusy] = React.useState(false);

  const boosterEnabled = Boolean(boosterStatus?.enabled);

  const handleToggleBooster = async (nextEnabled: boolean) => {
    setBoosterBusy(true);
    try {
      await toggleBooster(nextEnabled);
    } finally {
      setBoosterBusy(false);
    }
  };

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

  const activeInstance =
    activeDoc?.instances.find((i) => i.instanceId === selectedInstanceId) ?? activeDoc?.instances[0];

  React.useEffect(() => {
    if (activeInstance) {
      setSelectedInstanceId(activeInstance.instanceId);
      setDraft({
        cpuCores: activeInstance.cpuCores,
        ramMb: activeInstance.ramMb,
        fpsTarget: activeInstance.fpsTarget,
        resolutionWidth: activeInstance.resolutionWidth,
        resolutionHeight: activeInstance.resolutionHeight,
        dpi: activeInstance.dpi,
        graphicsRenderer: activeInstance.graphicsRenderer,
        vsyncEnabled: activeInstance.vsyncEnabled,
        astcTextureMode: activeInstance.astcTextureMode,
      });
    }
  }, [activeInstance]);

  const cpuSchema = activeDoc?.settingsSchema.find((s) => s.key === 'cpuCores');
  const ramSchema = activeDoc?.settingsSchema.find((s) => s.key === 'ramMb');
  const fpsSchema = activeDoc?.settingsSchema.find((s) => s.key === 'fpsTarget');

  const handleOpenPreview = async () => {
    if (!selectedEmulatorId || !selectedInstanceId) return;
    setBusy(true);
    try {
      const p = await previewOptimization({
        emulatorId: selectedEmulatorId,
        instanceId: selectedInstanceId,
        profileId: 'custom',
        customSettings: draft,
      });
      setPreview(p);
      setPreviewOpen(true);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmApply = async () => {
    if (!selectedEmulatorId || !selectedInstanceId) return;
    setBusy(true);
    try {
      await applyOptimization({
        emulatorId: selectedEmulatorId,
        instanceId: selectedInstanceId,
        profileId: 'custom',
        customSettings: draft,
      });
      setPreviewOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Emulator Configuration (`bluestacks.conf`)</h2>
          <p className="text-sm text-text-secondary">
            Reads and validates real verified configuration keys while preserving all unrelated entries.
          </p>
        </div>

        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Select value={selectedEmulatorId} onChange={(e) => setSelectedEmulatorId(e.target.value)} className="w-full sm:w-56">
            {emulators.length === 0 ? (
              <option value="">No Emulator Detected</option>
            ) : (
              emulators.map((e) => (
                <option key={e.emulatorId} value={e.emulatorId}>
                  {e.displayName} ({e.version ?? 'unknown'})
                </option>
              ))
            )}
          </Select>

          <Select value={selectedInstanceId} onChange={(e) => setSelectedInstanceId(e.target.value)} className="w-full sm:w-44">
            {(activeDoc?.instances ?? []).map((i) => (
              <option key={i.instanceId} value={i.instanceId}>
                {i.displayName} ({i.instanceId})
              </option>
            ))}
          </Select>
        </div>
      </div>

      <Card className="border-primary/35 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                boosterEnabled
                  ? 'border-success/50 bg-success/15 text-success'
                  : 'border-border bg-canvas-elevated text-text-muted'
              }`}
            >
              <Zap className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-white">Booster</h3>
                <Badge variant={boosterEnabled ? 'success' : 'default'}>
                  {boosterEnabled ? 'ON' : 'OFF'}
                </Badge>
                <Badge variant={boosterEnabled ? 'secondary' : 'default'}>
                  CPU Priority: {boosterStatus?.priorityMode ?? (boosterEnabled ? 'AboveNormal' : 'Normal')}
                </Badge>
              </div>
              <p className="text-xs text-text-secondary">
                {boosterStatus?.summary ??
                  'Boosts verified HD-Player.exe CPU scheduling & PriorityBoost for smoother frame pacing without touching process memory.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={boosterEnabled ? 'primary' : 'outline'}
              size="sm"
              disabled={!isHost || boosterBusy || boosterEnabled}
              onClick={() => void handleToggleBooster(true)}
            >
              On
            </Button>
            <Button
              type="button"
              variant={!boosterEnabled ? 'danger' : 'outline'}
              size="sm"
              disabled={!isHost || boosterBusy || !boosterEnabled}
              onClick={() => void handleToggleBooster(false)}
            >
              Off
            </Button>
          </div>
        </div>
      </Card>

      {activeDoc && !activeDoc.isSupportedVersion ? (
        <Card className="border-danger/40 bg-danger/10 p-5 text-xs text-red-200">
          {activeDoc.unsupportedReason}
        </Card>
      ) : (
        <Card className="p-5 sm:p-6">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-white">
                  {activeDoc?.displayName ?? 'Emulator'} — {activeInstance?.displayName ?? selectedInstanceId}
                </h3>
                <Badge variant={activeDoc?.configFileExists ? 'success' : 'warning'}>
                  {activeDoc?.configFileExists ? 'bluestacks.conf Verified' : 'Config Missing'}
                </Badge>
              </div>
              <p className="font-mono text-[11px] text-text-muted">{activeDoc?.configFilePath}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant={activeInstance?.vulkanSupported ? 'success' : 'default'}>
                Vulkan: {activeInstance?.vulkanSupported ? 'Supported' : 'Unsupported'}
              </Badge>
              <Badge variant={activeDoc?.isCurrentlyRunning ? 'warning' : 'success'}>
                {activeDoc?.isCurrentlyRunning ? 'Running (Stop Before Write)' : 'Stopped'}
              </Badge>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-text-secondary">CPU Cores</span>
                <span className="font-semibold text-white">{draft.cpuCores} Cores</span>
              </div>
              <input
                type="range"
                min={cpuSchema?.minValue ?? 1}
                max={cpuSchema?.maxValue ?? 8}
                step={1}
                value={draft.cpuCores ?? 4}
                onChange={(e) => setDraft((prev) => ({ ...prev, cpuCores: Number(e.target.value) }))}
                className="w-full accent-primary"
              />
              <p className="text-[11px] text-text-muted">
                Schema bounds: {cpuSchema?.minValue ?? 1}–{cpuSchema?.maxValue ?? 8} Cores
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-text-secondary">Memory (RAM)</span>
                <span className="font-semibold text-secondary">{draft.ramMb} MB</span>
              </div>
              <input
                type="range"
                min={ramSchema?.minValue ?? 1024}
                max={ramSchema?.maxValue ?? 12288}
                step={512}
                value={draft.ramMb ?? 4096}
                onChange={(e) => setDraft((prev) => ({ ...prev, ramMb: Number(e.target.value) }))}
                className="w-full accent-secondary"
              />
              <p className="text-[11px] text-text-muted">
                Safe host bounds: {ramSchema?.minValue ?? 1024}–{ramSchema?.maxValue ?? 12288} MB
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-text-secondary">Frame Rate Limit (FPS)</span>
                <span className="font-semibold text-white">{draft.fpsTarget} FPS</span>
              </div>
              <input
                type="range"
                min={fpsSchema?.minValue ?? 30}
                max={fpsSchema?.maxValue ?? 240}
                step={15}
                value={draft.fpsTarget ?? 60}
                onChange={(e) => setDraft((prev) => ({ ...prev, fpsTarget: Number(e.target.value) }))}
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-text-secondary">Display Resolution</label>
              <Select
                value={`${draft.resolutionWidth}x${draft.resolutionHeight}`}
                onChange={(e) => {
                  const [w, h] = e.target.value.split('x').map(Number);
                  if (w && h) setDraft((prev) => ({ ...prev, resolutionWidth: w, resolutionHeight: h }));
                }}
              >
                {RESOLUTION_OPTIONS.map((opt) => (
                  <option key={opt.label} value={`${opt.width}x${opt.height}`}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-text-secondary">Graphics Renderer</label>
              <Select
                value={draft.graphicsRenderer}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    graphicsRenderer: e.target.value as 'DirectX' | 'OpenGL' | 'Vulkan',
                  }))
                }
              >
                <option value="OpenGL">OpenGL (gl)</option>
                <option value="DirectX">DirectX (dx)</option>
                {activeInstance?.vulkanSupported ? <option value="Vulkan">Vulkan (vl)</option> : null}
              </Select>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-text-secondary">Display DPI</label>
              <Select
                value={String(draft.dpi)}
                onChange={(e) => setDraft((prev) => ({ ...prev, dpi: Number(e.target.value) }))}
              >
                <option value="160">160 DPI (Low)</option>
                <option value="240">240 DPI (Standard)</option>
                <option value="320">320 DPI (High)</option>
              </Select>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-border bg-canvas-elevated p-3.5 text-xs">
              <span className="font-medium text-white">Enable VSync (`enable_vsync`)</span>
              <input
                type="checkbox"
                checked={Boolean(draft.vsyncEnabled)}
                onChange={(e) => setDraft((prev) => ({ ...prev, vsyncEnabled: e.target.checked }))}
              />
            </label>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-text-secondary">ASTC Texture Decoding</label>
              <Select
                value={draft.astcTextureMode}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    astcTextureMode: e.target.value as 'Disabled' | 'Software' | 'Hardware',
                  }))
                }
              >
                <option value="Disabled">Disabled</option>
                <option value="Software">Software</option>
                <option value="Hardware">Hardware</option>
              </Select>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
            <div className="flex items-center gap-2 text-xs text-amber-200">
              <ShieldAlert className="h-4 w-4 text-warning" />
              <span>Automatic SHA-256 backup runs prior to saving; rollback runs automatically if verification fails.</span>
            </div>
            <Button
              variant="primary"
              disabled={busy || !selectedEmulatorId || !activeDoc?.configFileExists}
              onClick={() => void handleOpenPreview()}
            >
              <Save className="h-4 w-4" />
              Preview Changes
            </Button>
          </div>
        </Card>
      )}

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Configuration Diff Preview"
        description="Review exact values before applying. Requires authenticated session and stopped emulator."
        footer={
          <>
            <Button variant="outline" onClick={() => setPreviewOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={busy || !isHost || !(preview?.canApply ?? false)}
              onClick={() => void handleConfirmApply()}
            >
              Backup &amp; Apply Changes
            </Button>
          </>
        }
      >
        {preview ? (
          <div className="space-y-3 text-xs">
            {preview.blockedReason ? (
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-amber-100">
                {preview.blockedReason}
              </div>
            ) : null}
            {!isHost ? (
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-amber-100">
                Authentication required to apply configuration mutations.
              </div>
            ) : null}
            <div className="space-y-1.5">
              {preview.changes.map((c) => (
                <div
                  key={c.key}
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas-elevated px-3 py-2"
                >
                  <span className="text-text-secondary">{c.label}</span>
                  <span className="font-mono text-white">
                    {c.beforeValue} → <strong className="text-secondary">{c.afterValue}</strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
