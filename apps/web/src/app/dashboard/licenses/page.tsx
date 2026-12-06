'use client';

import * as React from 'react';
import Link from 'next/link';
import { BookOpen, Check, Copy, KeyRound, Loader2, Plus, Sparkles } from 'lucide-react';
import type { LicenseDto } from '@jiass/contracts';
import { CustomerShell } from '@/components/layout/customer-shell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatShortDate } from '@/lib/utils';

export default function CustomerLicensesPage() {
  const { pushToast } = useToast();
  const [licenses, setLicenses] = React.useState<LicenseDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [claimOpen, setClaimOpen] = React.useState(false);
  const [licenseInput, setLicenseInput] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [freeClaimBusy, setFreeClaimBusy] = React.useState(false);
  const [freeAccessMode, setFreeAccessMode] = React.useState(false);
  const [freshFreeKey, setFreshFreeKey] = React.useState<string | null>(null);
  const [copiedKey, setCopiedKey] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadLicenses = React.useCallback(async () => {
    try {
      const [licRes, planRes] = await Promise.all([
        apiRequest<{ licenses: LicenseDto[] }>('/api/customer/licenses'),
        apiRequest<{ freeAccessMode?: boolean }>('/api/plans').catch(() => ({ freeAccessMode: false })),
      ]);
      setLicenses(licRes.licenses);
      setFreeAccessMode(Boolean(planRes.freeAccessMode));
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load licenses',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  React.useEffect(() => {
    void loadLicenses();
  }, [loadLicenses]);

  const handleClaimFree = async () => {
    setFreeClaimBusy(true);
    try {
      const res = await apiRequest<{ plaintextKey: string; license: LicenseDto }>(
        '/api/customer/licenses/claim-free',
        { method: 'POST', body: {} },
      );
      setFreshFreeKey(res.plaintextKey);
      pushToast({
        tone: 'success',
        title: 'Free Beta License Generated!',
        description: 'Copy your key now and activate it in the Windows Agent.',
      });
      await loadLicenses();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to claim free license',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setFreeClaimBusy(false);
    }
  };

  const handleCopyFreshKey = async () => {
    if (!freshFreeKey) return;
    try {
      await navigator.clipboard.writeText(freshFreeKey);
      setCopiedKey(true);
      pushToast({ tone: 'info', title: 'Copied license key' });
      setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      pushToast({ tone: 'warning', title: 'Clipboard unavailable' });
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = licenseInput.trim().toUpperCase();
    if (!/^JIASS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(cleaned)) {
      setError('Enter key in format JIASS-XXXX-XXXX-XXXX.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await apiRequest<{ license: LicenseDto }>('/api/customer/licenses/claim', {
        method: 'POST',
        body: { licenseKey: cleaned },
      });
      pushToast({ tone: 'success', title: 'License claimed to your account' });
      setLicenseInput('');
      setClaimOpen(false);
      await loadLicenses();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to claim license.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CustomerShell title="License Management">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Your Software Licenses</h2>
          <p className="text-sm text-text-secondary">
            Track activation status, expiration dates, and device seat limits stored in Cloudflare D1.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {freeAccessMode && licenses.filter((l) => l.status === 'active' || l.status === 'pending').length === 0 ? (
            <Button variant="primary" onClick={() => void handleClaimFree()} disabled={freeClaimBusy}>
              <Sparkles className="h-4 w-4" />
              {freeClaimBusy ? 'Generating Key...' : 'Generate Free Beta Key'}
            </Button>
          ) : null}
          <Button variant={freeAccessMode ? 'outline' : 'primary'} onClick={() => setClaimOpen(true)}>
            <Plus className="h-4 w-4" />
            Claim License Key
          </Button>
        </div>
      </div>

      {freshFreeKey ? (
        <Card className="border-success/50 bg-success/10">
          <CardHeader>
            <CardTitle className="text-base text-emerald-200">
              Your Free Beta License Key (Shown Once — Copy Now)
            </CardTitle>
            <CardDescription className="text-emerald-100/80">
              Paste this key inside the Windows Agent (`http://127.0.0.1:4545` -&gt; License Information) to bind up to 3 PCs.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <code className="rounded-lg border border-success/40 bg-canvas px-4 py-2 font-mono text-base font-bold text-white">
              {freshFreeKey}
            </code>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" onClick={() => void handleCopyFreshKey()}>
                {copiedKey ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedKey ? 'Copied!' : 'Copy Key'}
              </Button>
              <Link href="/dashboard/manual">
                <Button variant="outline" size="sm">
                  <BookOpen className="h-4 w-4" />
                  Follow Setup Manual
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {freeAccessMode && licenses.filter((l) => l.status === 'active' || l.status === 'pending').length === 0 ? (
        <Card className="border-secondary/40 bg-gradient-to-r from-primary/15 via-surface to-secondary/15">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-5">
            <div>
              <p className="text-sm font-semibold text-white">Open Beta Testing is Free (`$0`)</p>
              <p className="text-xs text-text-secondary">
                Generate your free 90-day Pro testing license key (up to 3 Windows PCs) immediately without payment.
              </p>
            </div>
            <Button variant="primary" onClick={() => void handleClaimFree()} disabled={freeClaimBusy}>
              <Sparkles className="h-4 w-4" />
              {freeClaimBusy ? 'Generating Key...' : 'Generate Free Beta Key'}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading licenses...
        </div>
      ) : licenses.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <KeyRound className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-text-primary">No licenses linked to this account</p>
            <p className="mt-1 text-xs text-text-secondary">
              Claim an admin-issued license key above to get started.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {licenses.map((lic) => {
            const pct = Math.min(100, Math.round((lic.activeDevicesCount / lic.maxDevices) * 100));
            return (
              <Card key={lic.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle className="font-mono text-base text-white">{lic.licenseKeyMasked}</CardTitle>
                      <CardDescription>{lic.planName} Plan</CardDescription>
                    </div>
                    <Badge
                      variant={
                        lic.status === 'active'
                          ? 'success'
                          : lic.status === 'pending'
                            ? 'warning'
                            : 'danger'
                      }
                    >
                      {lic.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-canvas-elevated p-3 text-xs">
                    <div>
                      <p className="text-text-muted">Issued Date</p>
                      <p className="mt-0.5 font-medium text-text-primary">{formatShortDate(lic.issuedAt)}</p>
                    </div>
                    <div>
                      <p className="text-text-muted">Expiration Date</p>
                      <p className="mt-0.5 font-medium text-text-primary">
                        {lic.expiresAt ? formatShortDate(lic.expiresAt) : 'Lifetime'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-secondary">Device Limit Utilization</span>
                      <span className="font-semibold text-white">
                        {lic.activeDevicesCount} / {lic.maxDevices} devices
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-border">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-primary to-secondary"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={claimOpen}
        onClose={() => setClaimOpen(false)}
        title="Claim License Key"
        description="Bind an unassigned admin-issued license key to your account."
      >
        <form onSubmit={handleClaim} className="space-y-4">
          {error ? (
            <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-red-200">{error}</div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="claim-key">License Key</Label>
            <Input
              id="claim-key"
              value={licenseInput}
              onChange={(e) => setLicenseInput(e.target.value)}
              placeholder="JIASS-XXXX-XXXX-XXXX"
              className="font-mono uppercase"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setClaimOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Claiming...' : 'Claim License'}
            </Button>
          </div>
        </form>
      </Modal>
    </CustomerShell>
  );
}
