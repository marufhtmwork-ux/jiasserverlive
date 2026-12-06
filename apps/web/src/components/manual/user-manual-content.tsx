'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  KeyRound,
  Laptop,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';

function CopyCommandBox({ command, label }: { command: string; label?: string }) {
  const { pushToast } = useToast();
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      pushToast({ tone: 'info', title: 'Copied command to clipboard' });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast({ tone: 'warning', title: 'Clipboard access unavailable' });
    }
  };

  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-canvas p-3 text-xs">
      {label ? <p className="text-[11px] font-medium text-text-muted">{label}</p> : null}
      <div className="flex items-center justify-between gap-2">
        <code className="overflow-x-auto font-mono text-secondary">{command}</code>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] text-text-secondary hover:border-secondary hover:text-white"
        >
          {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

export function UserManualContent({ inPortal = false }: { inPortal?: boolean }) {
  return (
    <div className="space-y-6">
      <Card className="border-primary/40 bg-gradient-to-br from-primary/10 via-surface to-secondary/10">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <BookOpen className="h-5 w-5 text-secondary" />
                <CardTitle className="text-xl text-white">JIASS Emulator Optimizer — Complete User Manual</CardTitle>
              </div>
              <CardDescription>
                Follow these 5 steps after creating your account to activate your free license, install the Windows
                Agent, optimize BlueStacks / MSI App Player, and monitor from your phone over Wi-Fi.
              </CardDescription>
            </div>
            <Badge variant="success">Free Open Beta Guide</Badge>
          </div>
        </CardHeader>
        {inPortal ? (
          <CardContent className="flex flex-wrap gap-2.5 pt-0">
            <Link href="/dashboard/licenses">
              <Button variant="primary" size="sm">
                <KeyRound className="h-4 w-4" />
                Step 1: Get Free License Key
              </Button>
            </Link>
            <Link href="/dashboard/download">
              <Button variant="outline" size="sm">
                <Download className="h-4 w-4" />
                Step 2: Go to Installer Download
              </Button>
            </Link>
          </CardContent>
        ) : null}
      </Card>

      {/* Step 1 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4 text-primary" />
              Step 1 — Generate &amp; Copy Your Free Testing License Key
            </CardTitle>
            <Badge variant="primary">Web Portal</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-text-secondary">
          <ol className="list-inside list-decimal space-y-1.5">
            <li>
              Sign in to your account and open{' '}
              <Link href="/dashboard/licenses" className="font-medium text-secondary underline">
                License Management
              </Link>
              .
            </li>
            <li>
              Click <strong className="text-white">Generate Free Beta License Key</strong>. While Free Open Beta is
              active, each account can generate a 90-day 3-PC Pro testing license immediately (`$0`).
            </li>
            <li>
              <strong className="text-amber-300">Copy the `JIASS-XXXX-XXXX-XXXX` key right away</strong> (for security,
              only a masked suffix is stored in the database afterward).
            </li>
          </ol>
        </CardContent>
      </Card>

      {/* Step 2 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Download className="h-4 w-4 text-secondary" />
              Step 2 — Install JIASS Windows Agent (`v1.0.1`, Windows 10/11 x64)
            </CardTitle>
            <Badge variant="secondary">Host Windows PC</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-text-secondary">
          <ol className="list-inside list-decimal space-y-1.5">
            <li>
              Download the latest <code className="font-mono text-white">.msi</code> installer (e.g.{' '}
              <code className="font-mono text-white">JiassEmulatorOptimizer-1.0.1-win-x64.msi</code>) from{' '}
              <Link href="/dashboard/download" className="font-medium text-secondary underline">
                Agent Download
              </Link>{' '}
              (or run the MSI provided in your release package).
            </li>
            <li>
              Double-click the `.msi` installer as Administrator. It installs the self-contained `.NET 10` Agent + Local
              Dashboard, registers the transparent <code className="font-mono text-white">JiassAgentService</code> to start
              automatically with Windows, and preserves user backups in{' '}
              <code className="font-mono text-text-primary">%ProgramData%\JIASS\Agent\backups\</code>.
            </li>
          </ol>
          <div className="rounded-lg border border-warning/35 bg-warning/10 p-3 text-xs text-amber-200">
            <strong>Windows SmartScreen Notice (Testing Builds):</strong> Because the beta `.msi` does not yet carry a
            commercial EV/OV Authenticode signature, Windows may prompt &quot;Windows protected your PC&quot; — click{' '}
            <em>More info -&gt; Run anyway</em> after verifying the SHA-256 checksum shown on the Download page.
          </div>
        </CardContent>
      </Card>

      {/* Step 3 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Laptop className="h-4 w-4 text-success" />
              Step 3 — Open Local Control Panel &amp; Activate Your PC
            </CardTitle>
            <Badge variant="success">http://127.0.0.1:4545</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-text-secondary">
          <ol className="list-inside list-decimal space-y-1.5">
            <li>
              Open Chrome or Edge on the Windows PC and visit{' '}
              <code className="font-mono text-secondary">http://127.0.0.1:4545</code>. Your browser automatically binds
              a secure loopback Host session.
            </li>
            <li>
              Click <strong className="text-white">License Information</strong> in the left sidebar, paste your{' '}
              <code className="font-mono text-white">JIASS-XXXX-XXXX-XXXX</code> key, and click{' '}
              <strong className="text-white">Activate Key on This PC</strong>.
            </li>
            <li>
              Credentials are protected by Windows DPAPI, and an offline `Ed25519` lease keeps working even if your PC
              briefly loses internet access.
            </li>
          </ol>
        </CardContent>
      </Card>

      {/* Step 4 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4 text-primary" />
              Step 4 — Optimize BlueStacks 5 / MSI App Player Safely
            </CardTitle>
            <Badge variant="secondary">Reversible + SHA-256 Backup</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-text-secondary">
          <ol className="list-inside list-decimal space-y-1.5">
            <li>
              Check <strong className="text-white">Emulator Manager</strong> to confirm your installed{' '}
              <strong className="text-white">BlueStacks 5</strong> and/or{' '}
              <strong className="text-white">MSI App Player</strong> (`HD-Player.exe`) is detected accurately.
            </li>
            <li>
              <strong className="text-amber-300">Important: Close/Stop the emulator before applying settings.</strong>{' '}
              Running emulators overwrite `bluestacks.conf` on exit, so the Agent blocks writes while running (`EMU_STOP_REQUIRED`).
            </li>
            <li>
              Open <strong className="text-white">Configuration</strong> -&gt; click{' '}
              <strong className="text-white">Create Backup</strong> (creates a SHA-256 verified safety snapshot).
            </li>
            <li>
              Open <strong className="text-white">Performance Optimizer</strong>, pick <strong className="text-white">Balanced</strong>,{' '}
              <strong className="text-white">Performance</strong>, or <strong className="text-white">Low Resource</strong>,
              inspect the exact before/after diff, and confirm Apply on the Host PC.
            </li>
          </ol>
          <div className="flex items-start gap-2 rounded-lg border border-success/35 bg-success/10 p-3 text-xs text-emerald-200">
            <RotateCcw className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <strong>Instant Rollback:</strong> Comments, GUIDs, and account settings in `bluestacks.conf` remain
              untouched. Click <em>Rollback Last Change</em> or restore any snapshot under Configuration anytime.
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Step 5 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Smartphone className="h-4 w-4 text-secondary" />
              Step 5 — Pair Your Phone / Laptop over Private Wi-Fi (LAN)
            </CardTitle>
            <Badge variant="default">Loopback-Only by Default</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-text-secondary">
          <ol className="list-inside list-decimal space-y-1.5">
            <li>
              Keep both your Windows Host PC and phone/second laptop on the{' '}
              <strong className="text-white">same Home or Office Private Wi-Fi/router</strong> (Guest Wi-Fi, hotspot AP
              Isolation, or an active VPN on the remote device blocks LAN <code className="font-mono">192.168.x.x</code>{' '}
              connections).
            </li>
            <li>Allow port 4545 for Private/Domain local subnets once from an Administrator PowerShell:</li>
          </ol>
          <CopyCommandBox
            label="1. Run once in PowerShell (Run as Administrator) to open TCP 4545:"
            command='powershell -ExecutionPolicy Bypass -File "C:\Program Files\JIASS\Emulator Optimizer\scripts\configure-firewall.ps1" -Action enable -Port 4545'
          />
          <ol start={3} className="list-inside list-decimal space-y-1.5">
            <li>
              <strong className="text-amber-300">
                Make sure your Windows Network Profile is set to <code className="font-mono">Private</code> (fixes{' '}
                <code className="font-mono">ERR_CONNECTION_TIMED_OUT</code>):
              </strong>{' '}
              Windows often defaults Ethernet/Wi-Fi to <code className="font-mono">Public</code>, which ignores Private
              firewall rules. Switch it via{' '}
              <strong className="text-white">
                Windows Settings -&gt; Network &amp; internet -&gt; Ethernet / Wi-Fi -&gt; Private network
              </strong>{' '}
              or run the command below as Administrator (replace <code className="font-mono">&quot;Ethernet&quot;</code>{' '}
              with <code className="font-mono">&quot;Wi-Fi&quot;</code> if using wireless):
            </li>
          </ol>
          <CopyCommandBox
            label="2. Set Ethernet (or Wi-Fi) profile from Public to Private in Administrator PowerShell:"
            command='Set-NetConnectionProfile -InterfaceAlias "Ethernet" -NetworkCategory Private'
          />
          <ol start={4} className="list-inside list-decimal space-y-1.5">
            <li>
              On the Windows Host PC browser (<code className="font-mono text-white">http://127.0.0.1:4545</code>), open{' '}
              <strong className="text-white">Device Management</strong>, click{' '}
              <strong className="text-white">Enable LAN Mode</strong>, note the{' '}
              <strong className="text-white">Primary LAN / Usable LAN</strong> URL (e.g.{' '}
              <code className="font-mono text-white">http://192.168.0.223:4545</code>), and click{' '}
              <strong className="text-white">Generate Pairing Code</strong>.
            </li>
            <li>
              On your phone or second laptop, scan the QR code or type the exact{' '}
              <code className="font-mono text-white">http://&lt;lan-ip&gt;:4545</code> address (use{' '}
              <strong className="text-white">http://</strong>, never <code className="font-mono">https://</code> or{' '}
              <code className="font-mono">127.0.0.1</code>), submit the 6-digit single-use code, and click{' '}
              <strong className="text-white">Approve</strong> under{' '}
              <strong className="text-white">Pending Device Approvals</strong> on the Windows Host PC.
            </li>
            <li>
              You can revoke any paired device in 1 click from Device Management (immediately closes its WebSocket stream
              with code <code className="font-mono">4001</code>).
            </li>
          </ol>

          <div className="grid gap-3 pt-1 text-xs sm:grid-cols-2">
            <div className="flex items-start gap-2 rounded-lg border border-border bg-canvas-elevated p-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                <strong className="text-white">Full Control on All Paired Devices:</strong> Once connected via the
                6-digit pairing code, Desktop, Laptop, and Phone sessions share identical read &amp; write access —
                Start/Restart/Shutdown emulators, apply/restore optimizations, manage backups, and approve devices from
                any paired screen. Keep LAN Mode disabled on untrusted Public Wi-Fi.
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-lg border border-border bg-canvas-elevated p-3">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>
                Uninstall anytime via Windows Apps (<code className="font-mono">PURGE_USER_DATA=0</code> preserves your
                emulator backups by default).
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1 text-xs text-text-muted">
            <Terminal className="h-3.5 w-3.5 text-secondary" />
            <span>
              Cloud Portal (<code className="font-mono">https://jiasserver.pages.dev</code>) and Local Agent (<code className="font-mono">127.0.0.1:4545</code>) keep your telemetry strictly on your LAN.
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-success">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Need help? Admins can inspect devices &amp; support tickets in Cloudflare Admin Console.</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
