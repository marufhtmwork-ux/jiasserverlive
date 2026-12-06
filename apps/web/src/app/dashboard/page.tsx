'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, CheckCircle2, Download, KeyRound, Laptop, Loader2, ShieldCheck, User } from 'lucide-react';
import type {
  AgentReleaseDto,
  CloudDeviceDto,
  CloudUser,
  LicenseDto,
  SubscriptionDto,
} from '@jiass/contracts';
import { CustomerShell } from '@/components/layout/customer-shell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatShortDate } from '@/lib/utils';

interface OverviewPayload {
  user: CloudUser;
  subscriptions: SubscriptionDto[];
  licenses: LicenseDto[];
  devices: CloudDeviceDto[];
  latestRelease: AgentReleaseDto | null;
}

export default function CustomerOverviewPage() {
  const [data, setData] = React.useState<OverviewPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    apiRequest<OverviewPayload>('/api/customer/overview')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiClientError ? err.message : 'Failed to load account overview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <CustomerShell title="Customer Overview">
        <div className="flex items-center gap-2 py-12 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading account data from Cloudflare D1...
        </div>
      </CustomerShell>
    );
  }

  if (error || !data) {
    return (
      <CustomerShell title="Customer Overview">
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-red-200">
          {error ?? 'Unable to load customer overview.'}
        </div>
      </CustomerShell>
    );
  }

  const primaryLicense = data.licenses.find((l) => l.status === 'active') ?? data.licenses[0];
  const activeSubscription = data.subscriptions.find((s) => s.status === 'active') ?? data.subscriptions[0];
  const activeDevices = data.devices.filter((d) => d.status === 'active');

  const remainingDays = primaryLicense?.expiresAt
    ? Math.max(0, Math.ceil((new Date(primaryLicense.expiresAt).getTime() - Date.now()) / 86400000))
    : null;

  return (
    <CustomerShell title="Customer Overview">
      <Card className="border-secondary/40 bg-gradient-to-r from-primary/15 via-surface to-secondary/15">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge variant="success">Free Testing Open</Badge>
              <span className="text-sm font-semibold text-white">New Account? Read the Step-by-Step User Manual</span>
            </div>
            <p className="text-xs text-text-secondary">
              Claim your free 3-PC Pro testing license, download `v1.0.0` Windows Agent, and optimize BlueStacks or MSI App Player safely.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard/manual">
              <Button variant="primary" size="sm">
                <BookOpen className="h-4 w-4" />
                Open User Manual
              </Button>
            </Link>
            {!primaryLicense ? (
              <Link href="/dashboard/licenses">
                <Button variant="secondary" size="sm">
                  <KeyRound className="h-4 w-4" />
                  Get Free License
                </Button>
              </Link>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Account</span>
              <User className="h-4 w-4 text-secondary" />
            </CardDescription>
            <CardTitle className="text-lg">{data.user.fullName}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <p className="truncate text-text-secondary">{data.user.email}</p>
            <Badge variant={data.user.emailVerified ? 'success' : 'warning'}>
              <CheckCircle2 className="h-3 w-3" />
              {data.user.emailVerified ? 'Email Verified' : 'Pending Verification'}
            </Badge>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Active License</span>
              <KeyRound className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="font-mono text-base">
              {primaryLicense?.licenseKeyMasked ?? 'No Active License'}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between text-xs">
            <Badge variant={primaryLicense?.status === 'active' ? 'success' : 'default'}>
              {primaryLicense?.status ?? 'none'}
            </Badge>
            <span className="text-text-secondary">
              {primaryLicense ? `${primaryLicense.planName} Tier` : 'Claim a license key'}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Subscription &amp; Validity</span>
              <ShieldCheck className="h-4 w-4 text-success" />
            </CardDescription>
            <CardTitle className="text-lg capitalize">
              {activeSubscription?.status ?? (primaryLicense ? primaryLicense.status : 'No Subscription')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <p className="text-text-secondary">
              {remainingDays !== null
                ? `${remainingDays} days remaining`
                : primaryLicense
                  ? 'Lifetime license'
                  : 'No active entitlement'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Bound Windows PCs</span>
              <Laptop className="h-4 w-4 text-secondary" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {activeDevices.length} / {primaryLicense?.maxDevices ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            <span>
              Remaining seats: {Math.max(0, (primaryLicense?.maxDevices ?? 0) - activeDevices.length)}
            </span>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Windows Agent Download</CardTitle>
            <CardDescription>
              Install the transparent Windows Background Service to activate your license and enable LAN control.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-canvas-elevated p-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-white">
                    {data.latestRelease?.fileName ?? 'No published release yet'}
                  </p>
                  {data.latestRelease ? (
                    <Badge variant="secondary">v{data.latestRelease.version}</Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-text-secondary">
                  {data.latestRelease
                    ? `${data.latestRelease.minOsVersion} • ${data.latestRelease.fileSizeMb} MB • Published ${formatShortDate(data.latestRelease.publishedAt)}`
                    : 'Download JiassEmulatorOptimizer-1.0.0-win-x64.msi from the Download page.'}
                </p>
              </div>
              <Link href="/dashboard/download">
                <Button variant="primary">
                  <Download className="h-4 w-4" />
                  Go to Download Page
                </Button>
              </Link>
            </div>
            <p className="text-xs text-text-muted">
              Release manifests and SHA-256 verification hashes are served directly from Cloudflare D1.
            </p>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
            <CardDescription>Manage your license, devices &amp; setup guide</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <Link href="/dashboard/manual" className="block">
              <div className="flex items-center justify-between rounded-lg border border-secondary/40 bg-secondary/10 px-4 py-3 text-sm font-medium text-white hover:border-secondary">
                <span>Read Step-by-Step User Manual</span>
                <ArrowRight className="h-4 w-4 text-secondary" />
              </div>
            </Link>
            <Link href="/dashboard/licenses" className="block">
              <div className="flex items-center justify-between rounded-lg border border-border bg-canvas-elevated px-4 py-3 text-sm hover:border-primary/60">
                <span>Claim or Inspect License Keys</span>
                <ArrowRight className="h-4 w-4 text-secondary" />
              </div>
            </Link>
            <Link href="/dashboard/devices" className="block">
              <div className="flex items-center justify-between rounded-lg border border-border bg-canvas-elevated px-4 py-3 text-sm hover:border-primary/60">
                <span>Inspect or Revoke Bound PCs</span>
                <ArrowRight className="h-4 w-4 text-secondary" />
              </div>
            </Link>
            <Link href="/dashboard/settings" className="block">
              <div className="flex items-center justify-between rounded-lg border border-border bg-canvas-elevated px-4 py-3 text-sm hover:border-primary/60">
                <span>Manage Profile, Password &amp; Sessions</span>
                <ArrowRight className="h-4 w-4 text-secondary" />
              </div>
            </Link>
          </CardContent>
        </Card>
      </div>
    </CustomerShell>
  );
}
