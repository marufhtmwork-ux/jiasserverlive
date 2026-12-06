'use client';

import * as React from 'react';
import { Ban, CheckCircle2, Copy, Loader2, Plus, Search } from 'lucide-react';
import type { LicenseDto, LicenseStatus, PlanDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Modal } from '@/components/ui/dialog';
import { Input, Label, Select } from '@/components/ui/input';
import { DataTable, Pagination, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatShortDate } from '@/lib/utils';

const PAGE_SIZE = 10;

export default function AdminLicensesPage() {
  const { pushToast } = useToast();
  const [licenses, setLicenses] = React.useState<LicenseDto[]>([]);
  const [plans, setPlans] = React.useState<PlanDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | LicenseStatus>('all');
  const [page, setPage] = React.useState(1);

  const [genOpen, setGenOpen] = React.useState(false);
  const [planId, setPlanId] = React.useState('plan_pro');
  const [maxDevices, setMaxDevices] = React.useState('3');
  const [durationDays, setDurationDays] = React.useState('30');
  const [assignEmail, setAssignEmail] = React.useState('');
  const [generatedKey, setGeneratedKey] = React.useState<string | null>(null);

  const [actionTarget, setActionTarget] = React.useState<{
    license: LicenseDto;
    nextStatus: LicenseStatus;
  } | null>(null);

  const loadAll = React.useCallback(async () => {
    try {
      const [licRes, planRes] = await Promise.all([
        apiRequest<{ licenses: LicenseDto[] }>(
          `/api/admin/licenses?status=${statusFilter}&q=${encodeURIComponent(query)}`,
        ),
        apiRequest<{ plans: PlanDto[] }>('/api/admin/plans'),
      ]);
      setLicenses(licRes.licenses);
      setPlans(planRes.plans);
      if (planRes.plans[0] && !planRes.plans.some((p) => p.id === planId)) {
        setPlanId(planRes.plans[0].id);
      }
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load licenses',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, planId, pushToast]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        generated: Array<{ plaintextKey: string }>;
      }>('/api/admin/licenses/generate', {
        method: 'POST',
        body: {
          planId,
          count: 1,
          maxDevices: Math.max(1, Number(maxDevices) || 1),
          durationDays: Math.max(1, Number(durationDays) || 30),
          customerEmail: assignEmail.trim() || undefined,
        },
      });
      const plaintext = res.generated[0]?.plaintextKey ?? null;
      setGeneratedKey(plaintext);
      pushToast({
        tone: 'success',
        title: 'License Generated in Cloudflare D1',
        description: 'Copy the key now — only the HMAC hash & mask are persisted.',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Generation failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  const handleStatusChange = async (licenseId: string, status: LicenseStatus) => {
    try {
      await apiRequest(`/api/admin/licenses/${encodeURIComponent(licenseId)}`, {
        method: 'PATCH',
        body: { status },
      });
      pushToast({ tone: 'success', title: `License status set to ${status}` });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Update failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  const totalPages = Math.max(1, Math.ceil(licenses.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = licenses.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <AdminShell title="Licenses Management">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search key mask or email..."
              className="pl-9"
            />
          </div>
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | LicenseStatus);
              setPage(1);
            }}
            className="w-full sm:w-40"
            aria-label="Filter licenses by status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="pending">Pending</option>
            <option value="suspended">Suspended</option>
            <option value="revoked">Revoked</option>
            <option value="expired">Expired</option>
          </Select>
        </div>

        <Button
          variant="primary"
          onClick={() => {
            setGeneratedKey(null);
            setGenOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Generate License
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading licenses...
        </div>
      ) : (
        <>
          <TableWrapper>
            <DataTable>
              <thead>
                <tr>
                  <Th>License Key</Th>
                  <Th>Customer</Th>
                  <Th>Plan</Th>
                  <Th>Device Usage</Th>
                  <Th>Expires</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((lic) => (
                  <tr key={lic.id} className="hover:bg-surface-hover/50">
                    <Td className="font-mono text-xs text-white">{lic.licenseKeyMasked}</Td>
                    <Td className="text-xs text-text-secondary">{lic.customerEmail ?? 'Unassigned'}</Td>
                    <Td className="text-xs text-text-primary">{lic.planName}</Td>
                    <Td className="text-xs text-text-primary">
                      {lic.activeDevicesCount} / {lic.maxDevices}
                    </Td>
                    <Td className="text-xs text-text-secondary">
                      {lic.expiresAt ? formatShortDate(lic.expiresAt) : 'Lifetime'}
                    </Td>
                    <Td>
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
                    </Td>
                    <Td className="text-right">
                      <div className="inline-flex gap-1.5">
                        {lic.status !== 'active' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setActionTarget({ license: lic, nextStatus: 'active' })}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Activate
                          </Button>
                        ) : null}
                        {lic.status !== 'revoked' ? (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setActionTarget({ license: lic, nextStatus: 'revoked' })}
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Revoke
                          </Button>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </TableWrapper>

          <Pagination
            page={safePage}
            totalPages={totalPages}
            totalItems={licenses.length}
            onPageChange={setPage}
          />
        </>
      )}

      <Modal
        open={genOpen}
        onClose={() => setGenOpen(false)}
        title="Generate License Key"
        description="Generates a cryptographically random key and stores only its HMAC-SHA256 hash in D1."
      >
        {generatedKey ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-secondary/40 bg-secondary/10 p-4 text-center">
              <p className="text-xs text-secondary">One-Time Plaintext Key (Not Stored in D1)</p>
              <p className="mt-2 font-mono text-lg font-bold text-white">{generatedKey}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(generatedKey);
                  pushToast({ tone: 'info', title: 'Copied key to clipboard' });
                }}
              >
                <Copy className="h-4 w-4" />
                Copy Key
              </Button>
              <Button variant="primary" onClick={() => setGenOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleGenerate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="gen-plan">Subscription Plan</Label>
              <Select id="gen-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.defaultMaxDevices} default PCs)
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="gen-dev">Max Devices</Label>
                <Input
                  id="gen-dev"
                  type="number"
                  min={1}
                  max={100}
                  value={maxDevices}
                  onChange={(e) => setMaxDevices(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gen-days">Valid Days</Label>
                <Input
                  id="gen-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gen-email">Assign Customer Email (Optional)</Label>
              <Input
                id="gen-email"
                type="email"
                value={assignEmail}
                onChange={(e) => setAssignEmail(e.target.value)}
                placeholder="customer@example.com"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setGenOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Generate Key
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(actionTarget)}
        onClose={() => setActionTarget(null)}
        onConfirm={() => {
          if (actionTarget) void handleStatusChange(actionTarget.license.id, actionTarget.nextStatus);
        }}
        variant={actionTarget?.nextStatus === 'revoked' ? 'danger' : 'primary'}
        title={`Set ${actionTarget?.license.licenseKeyMasked ?? ''} to ${actionTarget?.nextStatus ?? ''}?`}
        description="Updates license entitlement status immediately in Cloudflare D1."
        confirmLabel="Apply Status"
        note="Changes take effect immediately on Agent activation/heartbeat checks."
      />
    </AdminShell>
  );
}
