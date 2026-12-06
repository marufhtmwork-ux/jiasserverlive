'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CreditCard, KeyRound, Laptop, LifeBuoy, Loader2, Users } from 'lucide-react';
import type { AuditLogDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatCurrency, formatDateTime } from '@/lib/utils';

interface AdminOverviewResponse {
  stats: {
    totalUsers: number;
    activeUsers: number;
    totalLicenses: number;
    activeLicenses: number;
    activeDevices: number;
    totalDevices: number;
    revenueCents: number;
    openTickets: number;
  };
  recentAuditLogs: AuditLogDto[];
}

export default function AdminOverviewPage() {
  const [data, setData] = React.useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    apiRequest<AdminOverviewResponse>('/api/admin/overview')
      .then(setData)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : 'Unable to load overview.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <AdminShell title="Admin Overview">
        <div className="flex items-center gap-2 py-12 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading admin metrics from Cloudflare D1...
        </div>
      </AdminShell>
    );
  }

  if (error || !data) {
    return (
      <AdminShell title="Admin Overview">
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-red-200">
          {error ?? 'Failed to load admin overview.'}
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell title="Admin Overview">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Total Users</span>
              <Users className="h-4 w-4 text-secondary" />
            </CardDescription>
            <CardTitle className="text-2xl">{data.stats.totalUsers}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            {data.stats.activeUsers} active accounts
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Active Licenses</span>
              <KeyRound className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl">{data.stats.activeLicenses}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            {data.stats.totalLicenses} total issued keys
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Bound Windows PCs</span>
              <Laptop className="h-4 w-4 text-success" />
            </CardDescription>
            <CardTitle className="text-2xl">{data.stats.activeDevices}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            {data.stats.totalDevices} total device records
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Revenue &amp; Open Tickets</span>
              <CreditCard className="h-4 w-4 text-warning" />
            </CardDescription>
            <CardTitle className="text-2xl">{formatCurrency(data.stats.revenueCents)}</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-2 text-xs text-text-secondary">
            <LifeBuoy className="h-3.5 w-3.5 text-warning" />
            <span>{data.stats.openTickets} open/active tickets</span>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Recent Audit Events</CardTitle>
            <CardDescription>Live immutable Cloudflare D1 audit trail</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.recentAuditLogs.length === 0 ? (
              <p className="text-xs text-text-secondary">No audit events recorded yet.</p>
            ) : (
              data.recentAuditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-canvas-elevated px-4 py-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{log.action}</Badge>
                      <span className="font-medium text-white">{log.actorEmail}</span>
                    </div>
                    <p className="mt-1 truncate text-text-secondary">{log.metadataSummary}</p>
                  </div>
                  <span className="text-text-muted">{formatDateTime(log.createdAt)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Admin Operations Shortcuts</CardTitle>
            <CardDescription>Manage platform data directly in D1</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            {[
              { href: '/admin/licenses', label: 'Generate or Revoke Licenses' },
              { href: '/admin/customers', label: 'Review & Suspend Customers' },
              { href: '/admin/releases', label: 'Manage Agent Releases' },
              { href: '/admin/support', label: 'Respond to Support Tickets' },
            ].map((item) => (
              <Link key={item.href} href={item.href} className="block">
                <div className="flex items-center justify-between rounded-lg border border-border bg-canvas-elevated px-4 py-3 hover:border-primary/60">
                  <span>{item.label}</span>
                  <ArrowRight className="h-4 w-4 text-secondary" />
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
