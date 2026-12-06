import * as React from 'react';
import { Gamepad2, Search, Sliders } from 'lucide-react';
import type { OptimizationProfileSpecDto } from '@jiass/contracts';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card, Input, Modal } from '@/components/ui/ui-kit';

export function GamingProfilesPage() {
  const { optimizationProfiles, setActivePage } = useLocalDemo();
  const [query, setQuery] = React.useState('');
  const [inspecting, setInspecting] = React.useState<OptimizationProfileSpecDto | null>(null);

  const filtered = optimizationProfiles.filter(
    (p) =>
      p.name.toLowerCase().includes(query.toLowerCase()) ||
      p.description.toLowerCase().includes(query.toLowerCase()) ||
      p.tagline.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Adaptive Optimization Profiles</h2>
          <p className="text-sm text-text-secondary">
            Profiles automatically bounded to your host PC RAM, CPU cores, and verified emulator capabilities.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter profiles..."
            className="pl-9"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card className="p-10 text-center">
          <Gamepad2 className="mx-auto h-10 w-10 text-text-muted" />
          <p className="mt-3 text-sm font-medium text-white">No profiles match your filter</p>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {filtered.map((prof) => (
            <Card key={prof.id} className="flex flex-col justify-between p-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <Badge variant="secondary">{prof.tier}</Badge>
                  <Badge variant="default">Adapted: {prof.adaptedToHostCores}C / {Math.round(prof.adaptedToHostRamMb / 1024)}GB</Badge>
                </div>
                <h3 className="text-base font-bold text-white">{prof.name}</h3>
                <p className="text-xs text-text-secondary">{prof.description}</p>

                {prof.id !== 'custom' ? (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-canvas-elevated p-3 text-xs">
                    <div>
                      <span className="text-text-muted">CPU / RAM</span>
                      <p className="font-semibold text-white">
                        {prof.targetSettings.cpuCores} Cores • {prof.targetSettings.ramMb} MB
                      </p>
                    </div>
                    <div>
                      <span className="text-text-muted">FPS / Res</span>
                      <p className="font-semibold text-secondary">
                        {prof.targetSettings.fpsTarget} FPS • {prof.targetSettings.resolutionWidth}x
                        {prof.targetSettings.resolutionHeight}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-border bg-canvas-elevated p-3 text-xs text-text-secondary">
                    Configure manual values safely inside the Configuration editor.
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {prof.recommendedFor.map((tag) => (
                    <Badge key={tag} variant="default">
                      {tag}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="mt-5 flex gap-2 border-t border-border pt-4">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setInspecting(prof)}>
                  <Sliders className="h-3.5 w-3.5" />
                  Details
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  onClick={() => setActivePage(prof.id === 'custom' ? 'configuration' : 'optimizer')}
                >
                  {prof.id === 'custom' ? 'Customize' : 'Open Diff'}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(inspecting)}
        onClose={() => setInspecting(null)}
        title={inspecting?.name ?? 'Profile Details'}
        description="Safe schema-bounded optimization specification."
        footer={
          <Button variant="primary" onClick={() => setInspecting(null)}>
            Close
          </Button>
        }
      >
        {inspecting ? (
          <div className="space-y-3 text-xs">
            <p className="text-text-secondary">{inspecting.description}</p>
            <p className="text-amber-200">{inspecting.notes}</p>
            <pre className="overflow-x-auto rounded-lg border border-border bg-canvas-elevated p-3 font-mono text-secondary">
              {JSON.stringify(inspecting.targetSettings, null, 2)}
            </pre>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
