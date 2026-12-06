import * as React from 'react';
import { Laptop, Lock, RefreshCw, ShieldAlert, Smartphone, Wifi, WifiOff } from 'lucide-react';
import { useLocalDemo } from '@/state/local-demo-context';
import { Badge, Button, Card, Input } from '@/components/ui/ui-kit';

export function ConnectionAndPairingGate() {
  const {
    connectionState,
    connectionError,
    agentBaseUrl,
    setAgentBaseUrl,
    reconnectAgent,
    bootstrapHostSession,
    submitLanPairingRequest,
    pollPairingCompletion,
    enterOfflineDemoMode,
  } = useLocalDemo();

  const isLoopbackHost = ['127.0.0.1', 'localhost', '::1'].includes(window.location.hostname.toLowerCase());

  const initialChallenge = React.useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('pair') ?? '';
  }, []);

  const [urlInput, setUrlInput] = React.useState(agentBaseUrl || 'http://127.0.0.1:4545');
  const [urlErr, setUrlErr] = React.useState<string | null>(null);

  const [pairingCode, setPairingCode] = React.useState('');
  const [deviceLabel, setDeviceLabel] = React.useState(() =>
    /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'Mobile Browser' : 'LAN Laptop',
  );
  const [clientType, setClientType] = React.useState<'mobile' | 'laptop'>(() =>
    /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'mobile' : 'laptop',
  );
  const [pairingBusy, setPairingBusy] = React.useState(false);
  const [pairingError, setPairingError] = React.useState<string | null>(null);
  const [pendingApprovalId, setPendingApprovalId] = React.useState<string | null>(null);

  const isLocalHostOrigin =
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === 'localhost';

  React.useEffect(() => {
    if (!pendingApprovalId) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const status = await pollPairingCompletion(pendingApprovalId);
        if (cancelled) return;
        if (status === 'approved') {
          setPendingApprovalId(null);
        } else if (status === 'rejected' || status === 'expired') {
          setPendingApprovalId(null);
          setPairingError(`Pairing ${status}. Generate a new code on your Windows PC.`);
        }
      } catch (err) {
        if (cancelled) return;
        setPendingApprovalId(null);
        setPairingError(err instanceof Error ? err.message : 'Pairing approval check failed.');
      }
    }, 1500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pendingApprovalId, pollPairingCompletion]);

  const handleConnectUrl = async (target: string) => {
    setUrlErr(null);
    try {
      setAgentBaseUrl(target);
      await reconnectAgent();
    } catch (err) {
      setUrlErr(err instanceof Error ? err.message : 'Invalid Agent URL.');
    }
  };

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairingError(null);
    setPairingBusy(true);
    try {
      const outcome = await submitLanPairingRequest({
        challengeId: initialChallenge || null,
        pairingCode: pairingCode.trim(),
        deviceLabel: deviceLabel.trim() || 'LAN Browser',
        clientType,
      });
      setPendingApprovalId(outcome.approvalId);
    } catch (err) {
      setPairingError(err instanceof Error ? err.message : 'Pairing failed.');
    } finally {
      setPairingBusy(false);
    }
  };

  if (connectionState === 'offline') {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card className="space-y-5 p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-danger/40 bg-danger/15 text-danger">
                <WifiOff className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">Connect to JIASS Windows Agent</h2>
                <p className="text-xs text-text-secondary">
                  Select localhost on this Windows PC or enter your Windows PC&apos;s Private LAN URL.
                </p>
              </div>
            </div>
            <Badge variant="danger">Offline</Badge>
          </div>

          {connectionError ? (
            <div className="rounded-lg border border-danger/35 bg-danger/10 p-3 text-xs text-red-200">
              {connectionError}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Button
              variant="primary"
              onClick={() => void handleConnectUrl(isLoopbackHost ? '' : 'http://127.0.0.1:4545')}
            >
              <Laptop className="h-4 w-4" />
              Use This Windows PC (127.0.0.1)
            </Button>
            <Button variant="outline" onClick={() => void reconnectAgent()}>
              <RefreshCw className="h-4 w-4" />
              Retry Current Host
            </Button>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <label className="block text-xs font-medium text-text-secondary">
              Connect via LAN IP Address
            </label>
            <div className="flex flex-wrap gap-2">
              <Input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="http://192.168.1.105:4545"
                className="flex-1"
              />
              <Button variant="secondary" onClick={() => void handleConnectUrl(urlInput)}>
                <Wifi className="h-4 w-4" />
                Connect LAN
              </Button>
            </div>
            {urlErr ? <p className="text-xs text-danger">{urlErr}</p> : null}
          </div>

          {import.meta.env.DEV ? (
            <div className="flex items-center justify-between border-t border-border pt-4 text-xs">
              <span className="text-text-muted">Need to preview UI while Agent service is stopped?</span>
              <Button variant="ghost" size="sm" onClick={enterOfflineDemoMode}>
                Open Offline Demo Mode
              </Button>
            </div>
          ) : null}
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg py-6">
      <Card className="space-y-5 p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-secondary/40 bg-secondary/15 text-secondary">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Pair Device with Windows PC</h2>
              <p className="text-xs text-text-secondary">
                Enter the temporary 6-digit code generated on your Windows PC, then approve access on the PC.
              </p>
            </div>
          </div>
          <Badge variant="warning">Auth Required</Badge>
        </div>

        {window.location.protocol === 'http:' && !isLocalHostOrigin ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 p-3 text-xs text-amber-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>
              <strong>LAN HTTP Notice:</strong> Plain HTTP is active on your local Wi-Fi subnet without TLS transport encryption. Use trusted Private home networks only.
            </span>
          </div>
        ) : null}

        {isLocalHostOrigin ? (
          <div className="rounded-xl border border-primary/40 bg-primary/10 p-4 text-xs">
            <p className="font-semibold text-white">Host PC Local Access Detected</p>
            <p className="mt-1 text-text-secondary">
              Authenticate directly from this Windows Host PC (`127.0.0.1`) to manage LAN mode and approve mobile devices.
            </p>
            <Button className="mt-3" variant="primary" onClick={() => void bootstrapHostSession()}>
              Connect as Windows Host PC
            </Button>
          </div>
        ) : null}

        {pendingApprovalId ? (
          <div className="space-y-3 rounded-xl border border-secondary/40 bg-secondary/10 p-5 text-center">
            <RefreshCw className="mx-auto h-8 w-8 animate-spin text-secondary" />
            <h3 className="text-sm font-semibold text-white">Waiting for Host PC Approval…</h3>
            <p className="text-xs text-text-secondary">
              Look at your Windows PC dashboard under <strong>Device Management</strong> and click <strong>Approve</strong> for{' '}
              <span className="font-semibold text-white">{deviceLabel}</span>.
            </p>
          </div>
        ) : (
          <form onSubmit={(e) => void handlePairSubmit(e)} className="space-y-4">
            {pairingError ? (
              <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-red-200">
                {pairingError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-text-secondary">6-Digit Pairing Code</label>
              <Input
                value={pairingCode}
                onChange={(e) => setPairingCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                inputMode="numeric"
                maxLength={6}
                className="text-center font-mono text-2xl tracking-[0.35em]"
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-text-secondary">Device Name</label>
                <Input
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  placeholder="Pixel 9 / MacBook"
                  maxLength={48}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-text-secondary">Device Type</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setClientType('mobile')}
                    className={`flex h-10 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                      clientType === 'mobile'
                        ? 'border-secondary bg-secondary/15 text-white'
                        : 'border-border bg-canvas-elevated text-text-secondary'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" /> Mobile
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientType('laptop')}
                    className={`flex h-10 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                      clientType === 'laptop'
                        ? 'border-secondary bg-secondary/15 text-white'
                        : 'border-border bg-canvas-elevated text-text-secondary'
                    }`}
                  >
                    <Laptop className="h-3.5 w-3.5" /> Laptop
                  </button>
                </div>
              </div>
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={pairingBusy || pairingCode.length !== 6}>
              {pairingBusy ? 'Verifying Code…' : 'Request Pairing Approval'}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
