'use client';

import * as React from 'react';
import { ShieldCheck } from 'lucide-react';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiRequest } from '@/lib/api-client';

export default function AdminSettingsPage() {
  const [health, setHealth] = React.useState<{
    status: string;
    database: string;
    environment: string;
  } | null>(null);

  React.useEffect(() => {
    apiRequest<{ status: string; database: string; environment: string }>('/api/health')
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  return (
    <AdminShell title="Admin Settings">
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Security &amp; Runtime Architecture</CardTitle>
            <CardDescription>
              Server-enforced security policies active inside Cloudflare Pages Functions.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {[
              {
                name: 'Password Hashing',
                detail: 'Web Crypto PBKDF2-HMAC-SHA256 (100,000 iterations) + HMAC-SHA256 PASSWORD_PEPPER',
                badge: 'Active',
              },
              {
                name: 'Session & CSRF Security',
                detail: 'HttpOnly, SameSite=Lax cookies + D1 SHA-256 session hashes + X-CSRF-Token & Origin checks',
                badge: 'Active',
              },
              {
                name: 'License Key Storage',
                detail: 'HMAC-SHA256 hashed via LICENSE_HMAC_SECRET (no plaintext license keys persisted in D1)',
                badge: 'Active',
              },
              {
                name: 'Device Limit Enforcement',
                detail: 'Atomic SQLite conditional INSERT enforcing max_devices + unique active fingerprint index',
                badge: 'Active',
              },
              {
                name: 'Transactional Email Provider',
                detail: 'Configured via EMAIL_PROVIDER & EMAIL_API_KEY Cloudflare secrets (dev-outbox locally)',
                badge: 'Pending Prod Key',
              },
              {
                name: 'Payment Gateway Webhooks',
                detail: 'Pending payment provider selection (Stripe / Paddle / Lemon Squeezy)',
                badge: 'Pending',
              },
            ].map((row) => (
              <div
                key={row.name}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas-elevated p-4"
              >
                <div className="max-w-lg">
                  <p className="text-sm font-medium text-white">{row.name}</p>
                  <p className="mt-1 text-text-secondary">{row.detail}</p>
                </div>
                <Badge variant={row.badge === 'Active' ? 'success' : 'warning'}>{row.badge}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-secondary" />
              Cloudflare Backend Status
            </CardTitle>
            <CardDescription>Live response from GET /api/health</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {[
              { label: 'Hosting Target', val: 'jiasserver.pages.dev', badge: 'Cloudflare Pages' },
              { label: 'Database Binding', val: health?.database ?? 'cloudflare-d1', badge: health?.status ?? 'checked' },
              { label: 'Runtime Environment', val: health?.environment ?? 'local/preview/prod', badge: 'Workers' },
              { label: 'Admin Account Setup', val: 'scripts/bootstrap-admin.mjs', badge: 'CLI Bootstrap' },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between rounded-lg border border-border bg-canvas-elevated px-3.5 py-2.5"
              >
                <div>
                  <p className="text-text-muted">{row.label}</p>
                  <p className="font-mono text-white">{row.val}</p>
                </div>
                <Badge variant="default">{row.badge}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
