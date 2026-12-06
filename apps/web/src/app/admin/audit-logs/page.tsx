'use client';

import * as React from 'react';
import { Eye, Loader2, Search } from 'lucide-react';
import type { AuditLogDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { DataTable, Pagination, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';

const PAGE_SIZE = 15;

export default function AdminAuditLogsPage() {
  const { pushToast } = useToast();
  const [auditLogs, setAuditLogs] = React.useState<AuditLogDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [actorFilter, setActorFilter] = React.useState<'all' | AuditLogDto['actorType']>('all');
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState<AuditLogDto | null>(null);

  const loadLogs = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ auditLogs: AuditLogDto[] }>(
        `/api/admin/audit-logs?actorType=${actorFilter}&q=${encodeURIComponent(query)}`,
      );
      setAuditLogs(res.auditLogs);
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load audit logs',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [actorFilter, query, pushToast]);

  React.useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const totalPages = Math.max(1, Math.ceil(auditLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = auditLogs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <AdminShell title="Audit Logs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Filter action, actor or summary..."
            className="pl-9"
          />
        </div>
        <Select
          value={actorFilter}
          onChange={(e) => {
            setActorFilter(e.target.value as 'all' | AuditLogDto['actorType']);
            setPage(1);
          }}
          className="w-full sm:w-44"
        >
          <option value="all">All Actor Types</option>
          <option value="admin">Admin</option>
          <option value="customer">Customer</option>
          <option value="agent">Agent</option>
          <option value="system">System</option>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading audit logs...
        </div>
      ) : (
        <>
          <TableWrapper>
            <DataTable>
              <thead>
                <tr>
                  <Th>Action</Th>
                  <Th>Actor</Th>
                  <Th>Target</Th>
                  <Th>Metadata</Th>
                  <Th>Timestamp</Th>
                  <Th className="text-right">Details</Th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((log) => (
                  <tr key={log.id} className="hover:bg-surface-hover/50">
                    <Td className="font-mono text-xs text-secondary">{log.action}</Td>
                    <Td>
                      <p className="text-xs text-white">{log.actorEmail}</p>
                      <Badge variant="default" className="mt-1">{log.actorType}</Badge>
                    </Td>
                    <Td className="font-mono text-xs text-text-secondary">
                      {log.targetType}:{log.targetId}
                    </Td>
                    <Td className="max-w-xs truncate text-xs text-text-secondary">{log.metadataSummary}</Td>
                    <Td className="text-xs text-text-secondary">{formatDateTime(log.createdAt)}</Td>
                    <Td className="text-right">
                      <Button size="sm" variant="outline" onClick={() => setSelected(log)}>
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
            totalItems={auditLogs.length}
            onPageChange={setPage}
          />
        </>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Audit Event ${selected?.id ?? ''}`}
        footer={
          <Button variant="primary" onClick={() => setSelected(null)}>
            Close
          </Button>
        }
      >
        {selected ? (
          <pre className="overflow-x-auto rounded-lg border border-border bg-canvas-elevated p-4 font-mono text-xs text-secondary">
            {JSON.stringify(selected, null, 2)}
          </pre>
        ) : null}
      </Modal>
    </AdminShell>
  );
}
