'use client';

import * as React from 'react';
import { CreditCard, Eye, Loader2, Search } from 'lucide-react';
import type { PaymentRecordDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Modal } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { DataTable, Pagination, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatCurrency, formatDateTime } from '@/lib/utils';

const PAGE_SIZE = 10;

export default function AdminPaymentsPage() {
  const { pushToast } = useToast();
  const [payments, setPayments] = React.useState<PaymentRecordDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | PaymentRecordDto['status']>('all');
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState<PaymentRecordDto | null>(null);

  const loadPayments = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ payments: PaymentRecordDto[] }>(
        `/api/admin/payments?status=${statusFilter}&q=${encodeURIComponent(query)}`,
      );
      setPayments(res.payments);
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load payments',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, pushToast]);

  React.useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const totalPages = Math.max(1, Math.ceil(payments.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = payments.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <AdminShell title="Payments Ledger">
      <div className="rounded-xl border border-warning/35 bg-warning/10 px-4 py-2.5 text-xs text-amber-100">
        Note: Automated payment gateway checkout &amp; webhook processing is pending provider selection. This view reads real records from D1 `payments`.
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search email or webhook event ID..."
            className="pl-9"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | PaymentRecordDto['status']);
            setPage(1);
          }}
          className="w-full sm:w-40"
        >
          <option value="all">All Statuses</option>
          <option value="succeeded">Succeeded</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading payments...
        </div>
      ) : paginated.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <CreditCard className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-white">No payment records in Cloudflare D1</p>
            <p className="mt-1 text-xs text-text-secondary">
              Records appear once payment gateway webhooks are configured and processed.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <TableWrapper>
            <DataTable>
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th>Plan</Th>
                  <Th>Amount</Th>
                  <Th>Provider &amp; Event</Th>
                  <Th>Status</Th>
                  <Th>Timestamp</Th>
                  <Th className="text-right">Details</Th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((pay) => (
                  <tr key={pay.id} className="hover:bg-surface-hover/50">
                    <Td className="text-xs text-white">{pay.customerEmail}</Td>
                    <Td className="text-xs text-text-secondary">{pay.planName}</Td>
                    <Td className="font-semibold text-white">{formatCurrency(pay.amountCents, pay.currency)}</Td>
                    <Td>
                      <p className="text-xs text-text-primary">{pay.provider}</p>
                      <p className="font-mono text-xs text-text-muted">{pay.externalEventId}</p>
                    </Td>
                    <Td>
                      <Badge
                        variant={
                          pay.status === 'succeeded'
                            ? 'success'
                            : pay.status === 'refunded'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {pay.status}
                      </Badge>
                    </Td>
                    <Td className="text-xs text-text-secondary">{formatDateTime(pay.createdAt)}</Td>
                    <Td className="text-right">
                      <Button size="sm" variant="outline" onClick={() => setSelected(pay)}>
                        <Eye className="h-3.5 w-3.5" />
                        Inspect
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
            totalItems={payments.length}
            onPageChange={setPage}
          />
        </>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Payment Event ${selected?.externalEventId ?? ''}`}
        footer={
          <Button variant="primary" onClick={() => setSelected(null)}>
            Close
          </Button>
        }
      >
        {selected ? (
          <div className="space-y-3 text-xs">
            <div className="space-y-2 rounded-lg border border-border bg-canvas-elevated p-4">
              <p><span className="text-text-muted">Customer:</span> {selected.customerEmail}</p>
              <p><span className="text-text-muted">Plan:</span> {selected.planName}</p>
              <p><span className="text-text-muted">Amount:</span> {formatCurrency(selected.amountCents, selected.currency)}</p>
              <p><span className="text-text-muted">Status:</span> {selected.status}</p>
              <p><span className="text-text-muted">Provider:</span> {selected.provider}</p>
            </div>
          </div>
        ) : null}
      </Modal>
    </AdminShell>
  );
}
