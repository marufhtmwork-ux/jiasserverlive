import * as React from 'react';
import { CheckCircle2, ExternalLink, KeyRound, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card, ConfirmDialog, Input } from '@/components/ui/ui-kit';
import { formatDateTime } from '@/lib/utils';

export function LicenseInfoPage() {
  const {
    session,
    liveLicenseStatus,
    activateLiveLicense,
    syncLiveLicense,
    deactivateLiveLicense,
  } = useLocalDemo();

  const isHost = Boolean(session?.canManagePairing && session.clientType === 'host');
  const [licenseKeyInput, setLicenseKeyInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const status = liveLicenseStatus?.status ?? 'unlicensed';
  const badgeVariant =
    status === 'active'
      ? 'success'
      : status === 'unlicensed'
        ? 'default'
        : 'danger';

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseKeyInput.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await activateLiveLicense(licenseKeyInput.trim());
      setLicenseKeyInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'License activation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await syncLiveLicense();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cloud lease sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivate = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await deactivateLiveLicense();
      setConfirmDeactivate(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to deactivate license.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Local License &amp; Lease Information</h2>
          <p className="text-sm text-text-secondary">
            Displays DPAPI-protected device activation state and Ed25519 offline lease status verified by the Windows Agent.
          </p>
        </div>
        <Badge variant={badgeVariant}>
          {status === 'active' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
          {status.toUpperCase()}
        </Badge>
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-danger/35 bg-danger/10 p-3 text-xs text-red-200">{errorMsg}</div>
      ) : null}

      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/40 bg-primary/15 text-primary">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <p className="font-mono text-lg font-bold text-white">
                {liveLicenseStatus?.maskedKey ?? 'No License Bound'}
              </p>
              <p className="text-xs text-text-secondary">
                {liveLicenseStatus?.planName ?? 'Activate with a JIASS license key on this Windows Host PC'}
              </p>
            </div>
          </div>
          {liveLicenseStatus?.leaseVerifiedOffline ? (
            <Badge variant="secondary">Ed25519 Lease Verified</Badge>
          ) : null}
        </div>

        <div className="mt-5 grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border bg-canvas-elevated p-3.5">
            <p className="text-text-muted">Bound Device ID</p>
            <p className="mt-1 truncate font-mono text-white">{liveLicenseStatus?.deviceId ?? '—'}</p>
          </div>
          <div className="rounded-lg border border-border bg-canvas-elevated p-3.5">
            <p className="text-text-muted">Subscription Expiry</p>
            <p className="mt-1 text-white">{formatDateTime(liveLicenseStatus?.expiresAt)}</p>
          </div>
          <div className="rounded-lg border border-border bg-canvas-elevated p-3.5">
            <p className="text-text-muted">Offline Lease Valid Until</p>
            <p className="mt-1 text-secondary">{formatDateTime(liveLicenseStatus?.leaseExpiresAt)}</p>
          </div>
          <div className="rounded-lg border border-border bg-canvas-elevated p-3.5">
            <p className="text-text-muted">Last Cloud Heartbeat</p>
            <p className="mt-1 text-white">{formatDateTime(liveLicenseStatus?.lastVerifiedAt)}</p>
          </div>
        </div>

        {isHost ? (
          <form onSubmit={(e) => void handleActivate(e)} className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-5">
            <Input
              value={licenseKeyInput}
              onChange={(e) => setLicenseKeyInput(e.target.value)}
              placeholder="JIASS-XXXX-XXXX-XXXX"
              className="max-w-xs font-mono"
            />
            <Button type="submit" variant="primary" disabled={busy || !licenseKeyInput.trim()}>
              Activate Key on This PC
            </Button>
            {liveLicenseStatus?.deviceId ? (
              <>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void handleSync()}>
                  <RefreshCw className="h-4 w-4" />
                  Sync Cloud Lease
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirmDeactivate(true)}
                >
                  <Trash2 className="h-4 w-4 text-danger" />
                  Deactivate Device
                </Button>
              </>
            ) : null}
          </form>
        ) : (
          <p className="mt-5 border-t border-border pt-4 text-xs text-text-muted">
            License activation and deactivation can only be performed from the Host Windows PC browser.
          </p>
        )}

        {liveLicenseStatus?.lastError ? (
          <p className="mt-3 text-xs text-warning">Last cloud sync note: {liveLicenseStatus.lastError}</p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-3">
          <a
            href={liveLicenseStatus?.cloudBaseUrl ?? 'https://jiasserver.pages.dev'}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-hover"
          >
            Manage Devices at jiasserver.pages.dev
            <ExternalLink className="h-4 w-4 text-secondary" />
          </a>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmDeactivate}
        onClose={() => setConfirmDeactivate(false)}
        onConfirm={() => void handleDeactivate()}
        title="Deactivate Windows Device"
        description="Removes local DPAPI device credentials and notifies the cloud server so this seat can be reassigned."
        confirmLabel={busy ? 'Deactivating…' : 'Deactivate Device'}
        variant="danger"
      />
    </div>
  );
}
