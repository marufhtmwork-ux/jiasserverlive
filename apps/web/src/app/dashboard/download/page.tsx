'use client';

import * as React from 'react';
import { CheckCircle2, Copy, Download, Loader2, ShieldCheck, Terminal } from 'lucide-react';
import type { AgentReleaseDto } from '@jiass/contracts';
import { CustomerShell } from '@/components/layout/customer-shell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { apiRequest } from '@/lib/api-client';
import { formatShortDate } from '@/lib/utils';

const INSTALL_STEPS = [
  {
    title: '1. Install v1.0.0 MSI on Windows 10/11 (x64)',
    body: 'Run JiassEmulatorOptimizer-1.0.0-win-x64.msi as Administrator on the PC running BlueStacks 5 or MSI App Player.',
  },
  {
    title: '2. Automatic Service Registration',
    body: 'The installer registers JiassAgentService (JIASS Emulator Optimizer Agent) to start automatically with Windows on http://127.0.0.1:4545.',
  },
  {
    title: '3. Activate Key & Pair Mobile over LAN',
    body: 'Open http://127.0.0.1:4545, paste your free JIASS-XXXX-XXXX-XXXX key under License Information, then follow the User Manual.',
  },
];

export default function CustomerDownloadPage() {
  const { pushToast } = useToast();
  const [releases, setReleases] = React.useState<AgentReleaseDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selectedChannel, setSelectedChannel] = React.useState<'stable' | 'beta'>('stable');

  React.useEffect(() => {
    apiRequest<{ releases: AgentReleaseDto[] }>('/api/customer/releases')
      .then((res) => setReleases(res.releases))
      .catch(() => setReleases([]))
      .finally(() => setLoading(false));
  }, []);

  const release = releases.find((r) => r.channel === selectedChannel) ?? releases[0];

  const handleCopyChecksum = async () => {
    if (!release) return;
    try {
      await navigator.clipboard.writeText(release.sha256Checksum);
      pushToast({ tone: 'info', title: 'Copied SHA-256 checksum' });
    } catch {
      pushToast({ tone: 'warning', title: 'Clipboard unavailable' });
    }
  };

  return (
    <CustomerShell title="Agent Download">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Windows Background Service Installer</h2>
          <p className="text-sm text-text-secondary">
            Self-contained `.NET 10 win-x64` Windows Agent MSI + embedded Local Control Panel (`v1.0.0`).
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-border bg-surface p-1">
          {(['stable', 'beta'] as const).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setSelectedChannel(ch)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                selectedChannel === ch ? 'bg-primary text-white' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {ch} Channel
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Checking published releases in Cloudflare D1...
        </div>
      ) : release ? (
        <Card className="border-primary/40">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <CardTitle className="text-xl text-white">
                    JIASS Windows Agent v{release.version}
                  </CardTitle>
                  <Badge variant={release.channel === 'stable' ? 'success' : 'warning'}>
                    {release.channel}
                  </Badge>
                  <Badge variant="secondary">WiX MSI x64</Badge>
                </div>
                <CardDescription>
                  {release.fileName} • {release.fileSizeMb} MB • {release.minOsVersion}
                </CardDescription>
              </div>

              {release.downloadUrl &&
              release.downloadUrl.startsWith('https://') &&
              !release.downloadUrl.includes('pending') ? (
                <a href={release.downloadUrl} target="_blank" rel="noreferrer">
                  <Button variant="primary" size="lg">
                    <Download className="h-4 w-4" />
                    Download Installer (v{release.version})
                  </Button>
                </a>
              ) : (
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() =>
                    pushToast({
                      tone: 'warning',
                      title: 'Release Download URL Not Uploaded Yet',
                      description:
                        'Admin needs to upload JiassEmulatorOptimizer-1.0.0-win-x64.msi to GitHub Releases or Cloudflare R2 and publish the URL in /admin/releases.',
                    })
                  }
                >
                  <Download className="h-4 w-4" />
                  Awaiting Release Host URL
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="rounded-xl border border-border bg-canvas-elevated p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold uppercase tracking-wider text-text-secondary">
                  SHA-256 Verification Hash
                </span>
                <button
                  type="button"
                  onClick={handleCopyChecksum}
                  className="inline-flex items-center gap-1.5 text-secondary hover:underline"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Hash
                </button>
              </div>
              <p className="mt-2 break-all font-mono text-text-primary">{release.sha256Checksum}</p>
            </div>

            <div className="grid gap-4 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-surface/60 p-3">
                <p className="text-text-muted">Release Date</p>
                <p className="mt-1 font-medium text-white">
                  {release.publishedAt ? formatShortDate(release.publishedAt) : 'Pre-release'}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface/60 p-3">
                <p className="text-text-muted">Service Name</p>
                <p className="mt-1 font-mono text-secondary">JiassAgentService</p>
              </div>
              <div className="rounded-lg border border-border bg-surface/60 p-3">
                <p className="text-text-muted">Local Control URL</p>
                <p className="mt-1 font-mono text-white">http://127.0.0.1:4545</p>
              </div>
            </div>

            <p className="text-sm text-text-secondary">{release.releaseNotes}</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-10 text-center text-sm text-text-secondary">
            No published releases found for this channel in Cloudflare D1.
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {INSTALL_STEPS.map((step) => (
          <Card key={step.title}>
            <CardHeader>
              <CardTitle className="text-base">{step.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed text-text-secondary">{step.body}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-success" />
            Transparency &amp; Safe Uninstallation Commitment
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-xs text-text-secondary sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>Visible in Windows Services (services.msc) and Add/Remove Programs.</span>
          </div>
          <div className="flex items-start gap-2">
            <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-secondary" />
            <span>Firewall rule scoped exclusively to Private/Domain local subnets on port 4545.</span>
          </div>
        </CardContent>
      </Card>
    </CustomerShell>
  );
}
