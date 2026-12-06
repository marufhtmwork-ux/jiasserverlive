import * as React from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Laptop,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type { PairedClientDto, PairingCodeCreatedDto } from '@jiass/contracts';
import { useLocalDemo } from '@/state/local-demo-context';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Modal,
} from '@/components/ui/ui-kit';
import { formatDateTime } from '@/lib/utils';

export function DeviceManagementPage() {
  const {
    session,
    networkStatus,
    pairedClients,
    pendingApprovals,
    toggleLanMode,
    generatePairingCode,
    cancelPairingCode,
    decideApproval,
    revokePairedClient,
  } = useLocalDemo();

  const isHost = Boolean(session?.canManagePairing);
  const [lanBusy, setLanBusy] = React.useState(false);
  const [pairModal, setPairModal] = React.useState<PairingCodeCreatedDto | null>(null);
  const [qrDataUrl, setQrDataUrl] = React.useState<string>('');
  const [revokeTarget, setRevokeTarget] = React.useState<PairedClientDto | null>(null);
  const [lanError, setLanError] = React.useState<string | null>(null);

  const handleToggleLan = async () => {
    setLanBusy(true);
    setLanError(null);
    try {
      await toggleLanMode(!(networkStatus?.lanEnabled ?? false));
    } catch (err) {
      setLanError(err instanceof Error ? err.message : 'Unable to toggle LAN mode.');
    } finally {
      setLanBusy(false);
    }
  };

  const handleGenerateCode = async () => {
    setLanError(null);
    try {
      const created = await generatePairingCode();
      const dataUrl = await QRCode.toDataURL(created.qrPayload, {
        width: 220,
        margin: 2,
        color: { dark: '#090D18', light: '#FFFFFF' },
      });
      setQrDataUrl(dataUrl);
      setPairModal(created);
    } catch (err) {
      setLanError(err instanceof Error ? err.message : 'Could not generate pairing code.');
    }
  };

  const handleClosePairModal = async () => {
    const activeId = pairModal?.challengeId;
    setPairModal(null);
    setQrDataUrl('');
    if (activeId) {
      try {
        await cancelPairingCode(activeId);
      } catch {
        // Ignore if already used/expired
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">LAN Connectivity &amp; Device Pairing</h2>
          <p className="text-sm text-text-secondary">
            Control explicit Private IPv4 LAN binding, approve mobile/laptop pairing codes, and revoke sessions.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant={networkStatus?.lanEnabled ? 'danger' : 'outline'}
            disabled={!isHost || lanBusy}
            onClick={() => void handleToggleLan()}
          >
            <Wifi className="h-4 w-4" />
            {networkStatus?.lanEnabled ? 'Disable LAN Mode' : 'Enable LAN Mode'}
          </Button>
          <Button
            variant="primary"
            disabled={!isHost || !(networkStatus?.lanEnabled ?? false)}
            onClick={() => void handleGenerateCode()}
          >
            <QrCode className="h-4 w-4" />
            Generate Pairing Code
          </Button>
        </div>
      </div>

      {lanError ? (
        <Card className="border-danger/40 bg-danger/10 p-4 text-xs text-red-200">{lanError}</Card>
      ) : null}

      {!isHost ? (
        <Card className="border-warning/35 bg-warning/10 p-4 text-xs text-amber-100">
          You are viewing from a paired remote device. Only the Windows Host PC (`127.0.0.1`) can toggle LAN mode, generate pairing codes, approve new devices, or revoke sessions.
        </Card>
      ) : null}

      {/* Pending Host Approvals */}
      {isHost && pendingApprovals.length > 0 ? (
        <Card className="border-warning/50 bg-warning/10 p-5">
          <h3 className="flex items-center gap-2 text-base font-semibold text-white">
            <ShieldAlert className="h-4 w-4 text-warning" />
            Pending Device Approvals ({pendingApprovals.length})
          </h3>
          <p className="mt-1 text-xs text-amber-100">
            Verify the requesting device name and LAN IP before granting session access.
          </p>

          <div className="mt-4 space-y-3">
            {pendingApprovals.map((req) => (
              <div
                key={req.approvalId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-canvas p-4 text-xs"
              >
                <div>
                  <p className="text-sm font-semibold text-white">{req.deviceLabel}</p>
                  <p className="text-text-secondary">
                    {req.clientType} • IP <span className="font-mono text-secondary">{req.remoteIp}</span> •{' '}
                    {req.browserSummary}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" onClick={() => void decideApproval(req.approvalId, true)}>
                    <Check className="h-3.5 w-3.5" /> Approve
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => void decideApproval(req.approvalId, false)}>
                    <X className="h-3.5 w-3.5" /> Reject
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Network Interfaces & Firewall Guide */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-semibold text-white">
              <Wifi className="h-4 w-4 text-secondary" />
              Detected Private LAN Interfaces
            </h3>
            <Badge variant={networkStatus?.lanEnabled ? 'success' : 'warning'}>
              {networkStatus?.lanEnabled ? 'Bound Private IPv4s' : 'Loopback Only (127.0.0.1)'}
            </Badge>
          </div>

          <div className="mt-4 space-y-2.5">
            {(networkStatus?.interfaces ?? []).length === 0 ? (
              <p className="text-xs text-text-muted">No non-loopback network interfaces found.</p>
            ) : (
              (networkStatus?.interfaces ?? []).map((nic, idx) => (
                <div
                  key={`${nic.interfaceName}-${nic.ipAddress}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas-elevated px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-medium text-white">
                      {nic.interfaceName} <span className="text-text-muted">({nic.interfaceType})</span>
                    </p>
                    <p className="font-mono text-secondary">
                      {nic.isUsableForLan ? nic.url : nic.excludeReason ?? nic.ipAddress}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {nic.isPrimary ? <Badge variant="primary">Primary LAN</Badge> : null}
                    <Badge variant={nic.isUsableForLan ? 'success' : 'default'}>
                      {nic.isUsableForLan ? 'Usable LAN' : nic.connectionStatus}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="space-y-3 p-5 lg:col-span-5">
          <h3 className="flex items-center gap-2 text-base font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-secondary" />
            Transport &amp; Firewall Notice
          </h3>
          <p className="text-xs leading-relaxed text-text-secondary">
            Plain HTTP (`http://&lt;lan-ip&gt;:{networkStatus?.port ?? 4545}`) on your Private Wi-Fi/LAN does not encrypt traffic in transit. Never enable LAN mode on untrusted Public Wi-Fi.
          </p>
          <div className="rounded-lg border border-border bg-canvas-elevated p-3 text-[11px]">
            <p className="font-semibold text-white">Manual Windows Firewall Rule (Administrator):</p>
            <code className="mt-1 block break-all font-mono text-secondary">
              New-NetFirewallRule -DisplayName &quot;JIASS Agent LAN&quot; -Direction Inbound -Protocol TCP -LocalPort {networkStatus?.port ?? 4545} -Profile Private -RemoteAddress LocalSubnet -Action Allow
            </code>
          </div>
        </Card>
      </div>

      {/* Paired Browser Devices */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-white">Active Paired Sessions</h3>
            <p className="text-xs text-text-secondary">
              Revoking a paired phone or laptop invalidates its cookie and closes its live WebSocket (`4001`).
            </p>
          </div>
          <Badge variant="secondary">{pairedClients.length} Active</Badge>
        </div>

        <div className="space-y-3">
          {pairedClients.map((client) => (
            <div
              key={client.clientId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-canvas-elevated p-4 text-xs"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface text-secondary">
                  {client.clientType === 'mobile' ? (
                    <Smartphone className="h-5 w-5" />
                  ) : (
                    <Laptop className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">{client.deviceLabel}</span>
                    {client.isCurrent ? <Badge variant="secondary">This Browser</Badge> : null}
                    <Badge variant="default">{client.clientType}</Badge>
                  </div>
                  <p className="text-text-secondary">
                    IP <span className="font-mono">{client.ipAddress}</span> • Last active{' '}
                    {formatDateTime(client.lastSeenAt)}
                  </p>
                </div>
              </div>

              {isHost && !client.isCurrent ? (
                <Button variant="danger" size="sm" onClick={() => setRevokeTarget(client)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Revoke Device
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      </Card>

      {/* Single-Use Pairing Code + Minimal QR Modal */}
      <Modal
        open={Boolean(pairModal)}
        onClose={() => void handleClosePairModal()}
        title="Pair Phone or Laptop on LAN"
        description="QR code contains only the LAN address and challenge ID — zero secrets or session tokens."
      >
        {pairModal ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-xl border border-border bg-canvas-elevated p-5 text-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="LAN Pairing QR Code"
                  className="h-48 w-48 rounded-lg border border-border bg-white p-2"
                />
              ) : null}
              <p className="mt-3 text-xs text-text-secondary">
                Single-Use 6-Digit Code (Expires {formatDateTime(pairModal.expiresAt)})
              </p>
              <p className="mt-1 font-mono text-3xl font-extrabold tracking-[0.35em] text-white">
                {pairModal.pairingCode}
              </p>
              <p className="mt-2 break-all font-mono text-xs text-secondary">{pairModal.qrPayload}</p>
            </div>
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => void handleClosePairModal()}>
                Cancel / Close Code
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) {
            void revokePairedClient(revokeTarget.clientId);
          }
        }}
        title={`Revoke ${revokeTarget?.deviceLabel ?? 'Client'}?`}
        description="Immediately terminates this paired browser's authenticated session and live WebSocket connection."
        confirmLabel="Revoke Session"
      />
    </div>
  );
}
