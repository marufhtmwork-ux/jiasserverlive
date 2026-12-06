'use client';

import * as React from 'react';
import { Loader2, Search, ShieldAlert, UserCheck } from 'lucide-react';
import type { CloudUser } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { DataTable, Pagination, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatShortDate } from '@/lib/utils';

const PAGE_SIZE = 10;

export default function AdminCustomersPage() {
  const { pushToast } = useToast();
  const [customers, setCustomers] = React.useState<CloudUser[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'active' | 'suspended'>('all');
  const [page, setPage] = React.useState(1);
  const [targetUser, setTargetUser] = React.useState<CloudUser | null>(null);

  const loadCustomers = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ users: CloudUser[] }>(
        `/api/admin/users?status=${statusFilter}&q=${encodeURIComponent(query)}`,
      );
      setCustomers(res.users);
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load users',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, pushToast]);

  React.useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const handleToggle = async (user: CloudUser) => {
    const nextStatus = user.accountStatus === 'active' ? 'suspended' : 'active';
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        body: { accountStatus: nextStatus },
      });
      pushToast({ tone: 'success', title: `User marked ${nextStatus}` });
      await loadCustomers();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Status update failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  const totalPages = Math.max(1, Math.ceil(customers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = customers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <AdminShell title="Customers Management">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search customer name or email..."
            className="pl-9"
          />
        </div>

        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | 'active' | 'suspended');
            setPage(1);
          }}
          className="w-full sm:w-44"
          aria-label="Filter customers by account status"
        >
          <option value="all">All Account Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading users from D1...
        </div>
      ) : (
        <>
          <TableWrapper>
            <DataTable>
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th>Role</Th>
                  <Th>Email Verification</Th>
                  <Th>Account Status</Th>
                  <Th>Joined</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((user) => (
                  <tr key={user.id} className="hover:bg-surface-hover/50">
                    <Td>
                      <p className="font-semibold text-white">{user.fullName}</p>
                      <p className="text-xs text-text-secondary">{user.email}</p>
                    </Td>
                    <Td>
                      <Badge variant={user.role === 'admin' ? 'primary' : 'default'}>{user.role}</Badge>
                    </Td>
                    <Td>
                      <Badge variant={user.emailVerified ? 'success' : 'warning'}>
                        {user.emailVerified ? 'Verified' : 'Unverified'}
                      </Badge>
                    </Td>
                    <Td>
                      <Badge variant={user.accountStatus === 'active' ? 'success' : 'danger'}>
                        {user.accountStatus}
                      </Badge>
                    </Td>
                    <Td className="text-xs text-text-secondary">{formatShortDate(user.createdAt)}</Td>
                    <Td className="text-right">
                      <Button
                        variant={user.accountStatus === 'active' ? 'danger' : 'secondary'}
                        size="sm"
                        disabled={user.role === 'admin'}
                        onClick={() => setTargetUser(user)}
                      >
                        {user.accountStatus === 'active' ? (
                          <>
                            <ShieldAlert className="h-3.5 w-3.5" /> Suspend
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" /> Reactivate
                          </>
                        )}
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
            totalItems={customers.length}
            onPageChange={setPage}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(targetUser)}
        onClose={() => setTargetUser(null)}
        onConfirm={() => {
          if (targetUser) void handleToggle(targetUser);
        }}
        variant={targetUser?.accountStatus === 'active' ? 'danger' : 'primary'}
        title={`${targetUser?.accountStatus === 'active' ? 'Suspend' : 'Reactivate'} ${targetUser?.fullName ?? ''}?`}
        description="Suspending an account immediately revokes all active D1 sessions."
        confirmLabel="Confirm Update"
        note="Writes directly to Cloudflare D1 users & sessions tables."
      />
    </AdminShell>
  );
}
