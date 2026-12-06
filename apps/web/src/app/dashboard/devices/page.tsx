'use client';

import * as React from 'react';
import { Laptop, Loader2, Search, Trash2 } from 'lucide-react';
import type { CloudDeviceDto } from '@jiass/contracts';
import { CustomerShell } from '@/components/layout/customer-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { DataTable, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';

export default function CustomerDevicesPage() {
  const { pushToast } = useToast();
  const [devices, setDevices] = React.useState<CloudDeviceDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'active' | 'revoked' | 'deactivated'>('all');
  const [targetDevice, setTargetDevice] = React.useState<CloudDeviceDto | null>(null);

  const loadDevices = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ devices: CloudDeviceDto[] }>('/api/customer/devices');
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
  }, [pushToast]);

  React.useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleRevoke = async (deviceId: string) => {
    try {
      await apiRequest(`/api/customer/devices/${encodeURIComponent(deviceId)}/revoke`, {
        method: 'POST',
      });
      pushToast({ tone: 'success', title: 'Device revoked and seat freed' });
      await loadDevices();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Revocation failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to revoke device.',
      });
    }
  };

  const filtered = devices
    .filter((d) => (statusFilter === 'all' ? true : d.status === statusFilter))
    .filter(
      (d) =>
        d.machineName.toLowerCase().includes(query.toLowerCase()) ||
        d.osVersion.toLowerCase().includes(query.toLowerCase()) ||
        d.lastLocalIp.includes(query),
    );

  return (
    <CustomerShell title="Device Management">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Registered Windows PCs</h2>
          <p className="text-sm text-text-secondary">
            Review hardware specs, Agent version, last heartbeat, and revoke bound PCs.
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search PC or IP..."
              className="pl-9"
            />
          </div>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="w-full sm:w-36"
            aria-label="Filter devices by status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="deactivated">Deactivated</option>
            <option value="revoked">Revoked</option>
          </Select>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading devices...
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Laptop className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-text-primary">No bound devices found</p>
            <p className="mt-1 text-xs text-text-secondary">
              Install the Windows Agent in Phase 3+ and activate with your license key.
            </p>
          </CardContent>
        </Card>
      ) : (
        <TableWrapper>
          <DataTable>
            <thead>
              <tr>
                <Th>PC Name &amp; Hardware</Th>
                <Th>License</Th>
                <Th>Agent / IP</Th>
                <Th>Last Connected</Th>
                <Th>Status</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((dev) => (
                <tr key={dev.id} className="hover:bg-surface-hover/50">
                  <Td>
                    <p className="font-semibold text-white">{dev.machineName}</p>
                    <p className="text-xs text-text-secondary">
                      {dev.osVersion} • {dev.cpuModel}
                    </p>
                  </Td>
                  <Td className="font-mono text-xs text-text-secondary">{dev.licenseKeyMasked}</Td>
                  <Td>
                    <p className="text-xs text-text-primary">v{dev.agentVersion}</p>
                    <p className="font-mono text-xs text-secondary">{dev.lastLocalIp}</p>
                  </Td>
                  <Td className="text-xs text-text-secondary">{formatDateTime(dev.lastSeenAt)}</Td>
                  <Td>
                    <Badge variant={dev.status === 'active' ? 'success' : 'danger'}>{dev.status}</Badge>
                  </Td>
                  <Td className="text-right">
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={dev.status !== 'active'}
                      onClick={() => setTargetDevice(dev)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Revoke
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </TableWrapper>
      )}

      <ConfirmDialog
        open={Boolean(targetDevice)}
        onClose={() => setTargetDevice(null)}
        onConfirm={() => {
          if (targetDevice) void handleRevoke(targetDevice.id);
        }}
        title={`Revoke ${targetDevice?.machineName ?? 'Device'}?`}
        description="Revoking immediately unbinds this Windows PC in Cloudflare D1 and frees its license seat."
        confirmLabel="Revoke Device"
        note="This operation updates Cloudflare D1 and records an audit log entry."
      />
    </CustomerShell>
  );
}
