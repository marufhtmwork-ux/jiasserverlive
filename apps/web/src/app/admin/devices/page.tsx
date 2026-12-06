'use client';

import * as React from 'react';
import { Ban, Loader2, Search } from 'lucide-react';
import type { CloudDeviceDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { DataTable, Pagination, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';

const PAGE_SIZE = 10;

export default function AdminDevicesPage() {
  const { pushToast } = useToast();
  const [devices, setDevices] = React.useState<CloudDeviceDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'active' | 'deactivated' | 'revoked'>('all');
  const [page, setPage] = React.useState(1);
  const [target, setTarget] = React.useState<CloudDeviceDto | null>(null);

  const loadDevices = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ devices: CloudDeviceDto[] }>(
        `/api/admin/devices?status=${statusFilter}&q=${encodeURIComponent(query)}`,
      );
      setDevices(res.devices);
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load devices',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, pushToast]);

  React.useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleRevoke = async (deviceId: string) => {
    try {
      await apiRequest(`/api/admin/devices/${encodeURIComponent(deviceId)}/revoke`, {
        method: 'POST',
      });
      pushToast({ tone: 'success', title: 'Device revoked in Cloudflare D1' });
      await loadDevices();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Revocation failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  const totalPages = Math.max(1, Math.ceil(devices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = devices.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <AdminShell title="Devices Monitor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search machine, email or IP..."
            className="pl-9"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as typeof statusFilter);
            setPage(1);
          }}
          className="w-full sm:w-40"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
          <option value="revoked">Revoked</option>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading devices...
        </div>
      ) : (
        <>
          <TableWrapper>
            <DataTable>
              <thead>
                <tr>
                  <Th>Machine &amp; OS</Th>
                  <Th>Customer</Th>
                  <Th>License</Th>
                  <Th>Agent / LAN IP</Th>
                  <Th>Last Seen</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((dev) => (
                  <tr key={dev.id} className="hover:bg-surface-hover/50">
                    <Td>
                      <p className="font-semibold text-white">{dev.machineName}</p>
                      <p className="text-xs text-text-secondary">{dev.osVersion}</p>
                    </Td>
                    <Td className="text-xs text-text-secondary">{dev.customerEmail}</Td>
                    <Td className="font-mono text-xs text-text-secondary">{dev.licenseKeyMasked}</Td>
                    <Td>
                      <p className="text-xs text-white">v{dev.agentVersion}</p>
                      <p className="font-mono text-xs text-secondary">{dev.lastLocalIp}</p>
                    </Td>
                    <Td className="text-xs text-text-secondary">{formatDateTime(dev.lastSeenAt)}</Td>
                    <Td>
                      <Badge variant={dev.status === 'active' ? 'success' : 'danger'}>{dev.status}</Badge>
                    </Td>
                    <Td className="text-right">
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={dev.status !== 'active'}
                        onClick={() => setTarget(dev)}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Force Revoke
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </TableWrapper>

          <Pagination
            page={safePage}
            totalPages={totalPages}
            totalItems={devices.length}
            onPageChange={setPage}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        onConfirm={() => {
          if (target) void handleRevoke(target.id);
        }}
        title={`Force Revoke ${target?.machineName ?? ''}?`}
        description="The Agent will lose license lease renewal on its next Cloud heartbeat."
        confirmLabel="Revoke Device"
        note="Updates device status to revoked in Cloudflare D1 and records an audit event."
      />
    </AdminShell>
  );
}
