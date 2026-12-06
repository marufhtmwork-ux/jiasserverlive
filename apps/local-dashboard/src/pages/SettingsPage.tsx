import * as React from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card, Select } from '@/components/ui/ui-kit';

export function SettingsPage() {
  const {
    session,
    networkStatus,
    agentVersion,
    protocolCompatible,
    updateStatus,
    checkAgentUpdates,
    settings,
    toggleLanMode,
    updateSettingsDemo,
  } = useLocalDemo();

  const isHost = Boolean(session?.canManagePairing);
  const [checkingUpdate, setCheckingUpdate] = React.useState(false);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      await checkAgentUpdates('stable');
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Local Agent &amp; Dashboard Settings</h2>
          <p className="text-sm text-text-secondary">
            Manage explicit Private LAN access, dashboard display preferences, and runtime version info.
          </p>
        </div>
        <Badge variant={networkStatus?.lanEnabled ? 'success' : 'default'}>
          {networkStatus?.lanEnabled ? 'LAN Mode Active' : 'Loopback Only'}
        </Badge>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="space-y-4 p-5 lg:col-span-7">
          <h3 className="text-base font-semibold text-white">Network &amp; Security Controls</h3>

          <label className="flex items-start justify-between gap-4 rounded-xl border border-border bg-canvas-elevated p-4">
            <div>
              <p className="text-sm font-medium text-white">Enable Private LAN Control Access</p>
              <p className="text-xs text-text-secondary">
                Allows paired laptops and phones on Private IPv4 interfaces to connect to port {settings.port}.
                {!isHost ? ' (Authenticated session required)' : ''}
              </p>
            </div>
            <input
              type="checkbox"
              disabled={!isHost}
              checked={networkStatus?.lanEnabled ?? false}
              onChange={(e) => void toggleLanMode(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-border bg-surface text-primary"
            />
          </label>

          <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-canvas-elevated p-4">
            <div>
              <p className="text-sm font-medium text-white">
                Mandatory Pre-Change SHA-256 Backups <Badge variant="success">Enforced</Badge>
              </p>
              <p className="text-xs text-text-secondary">
                Every emulator optimization or restore automatically creates a SHA-256 verified backup and rolls back on verification failure.
              </p>
            </div>
            <input type="checkbox" disabled checked readOnly className="mt-1 h-4 w-4" />
          </div>
        </Card>

        <div className="space-y-6 lg:col-span-5">
          <Card className="space-y-4 p-5">
            <h3 className="text-base font-semibold text-white">Display Preferences</h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-text-secondary">
                UI Chart Contrast Mode
              </label>
              <Select
                value={settings.highContrastCharts ? 'high' : 'normal'}
                onChange={(e) => updateSettingsDemo({ highContrastCharts: e.target.value === 'high' })}
              >
                <option value="normal">Standard Gaming Theme</option>
                <option value="high">High-Contrast Telemetry Lines</option>
              </Select>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-border bg-canvas-elevated p-3.5 text-xs">
              <span className="font-medium text-white">Compact Card Density</span>
              <input
                type="checkbox"
                checked={settings.compactDensity}
                onChange={(e) => updateSettingsDemo({ compactDensity: e.target.checked })}
              />
            </label>
          </Card>

          <Card className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-semibold text-white">
                <ShieldCheck className="h-4 w-4 text-secondary" />
                Windows Agent Runtime
              </h3>
              <Badge variant="success">Live</Badge>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-text-muted">Agent Version</span>
                <span className="font-mono text-white">{agentVersion?.agentVersion ?? settings.agentVersion}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Protocol Version</span>
                <span className="font-mono text-secondary">
                  {agentVersion?.protocolVersion ?? '1.0.0'}{' '}
                  <Badge variant={protocolCompatible ? 'success' : 'danger'}>
                    {protocolCompatible ? 'Compatible' : 'Mismatch'}
                  </Badge>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Bound Mode</span>
                <span className="font-mono text-white">{networkStatus?.bindMode ?? 'loopback_only'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Port</span>
                <span className="font-mono text-white">{networkStatus?.port ?? settings.port}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Authenticode Signing</span>
                <span className="font-mono text-text-secondary">
                  {updateStatus?.authenticodeSigned ? 'Signed' : 'Unsigned (Dev/No Cert)'}
                </span>
              </div>
            </div>

            {isHost ? (
              <div className="border-t border-border pt-3">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  disabled={checkingUpdate}
                  onClick={() => void handleCheckUpdates()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {checkingUpdate ? 'Checking Signed Manifest…' : 'Check Agent Release Manifest'}
                </Button>
                {updateStatus?.lastError ? (
                  <p className="mt-2 text-[11px] text-warning">{updateStatus.lastError}</p>
                ) : null}
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
