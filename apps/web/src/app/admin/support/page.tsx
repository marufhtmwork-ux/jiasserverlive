'use client';

import * as React from 'react';
import { LifeBuoy, Loader2, MessageSquare, Search } from 'lucide-react';
import type { SupportTicketDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Modal } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { DataTable, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';

export default function AdminSupportPage() {
  const { pushToast } = useToast();
  const [tickets, setTickets] = React.useState<SupportTicketDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | SupportTicketDto['status']>('all');
  const [activeTicketId, setActiveTicketId] = React.useState<string | null>(null);
  const [replyText, setReplyText] = React.useState('');
  const [nextStatus, setNextStatus] = React.useState<SupportTicketDto['status']>('in_progress');

  const loadTickets = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ tickets: SupportTicketDto[] }>('/api/admin/support');
      setTickets(res.tickets);
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load tickets',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  React.useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const filtered = tickets
    .filter((t) => (statusFilter === 'all' ? true : t.status === statusFilter))
    .filter(
      (t) =>
        t.subject.toLowerCase().includes(query.toLowerCase()) ||
        t.customerEmail.toLowerCase().includes(query.toLowerCase()),
    );

  const activeTicket = tickets.find((t) => t.id === activeTicketId) ?? null;

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    try {
      await apiRequest(`/api/admin/support/${encodeURIComponent(activeTicket.id)}`, {
        method: 'POST',
        body: { body: replyText.trim(), status: nextStatus },
      });
      setReplyText('');
      pushToast({ tone: 'success', title: 'Support reply saved in Cloudflare D1' });
      await loadTickets();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Reply failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  return (
    <AdminShell title="Support Tickets">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ticket subject or email..."
            className="pl-9"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportTicketDto['status'])}
          className="w-full sm:w-44"
        >
          <option value="all">All Ticket Statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="waiting_customer">Waiting Customer</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading support tickets...
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <LifeBuoy className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-white">No support tickets found</p>
          </CardContent>
        </Card>
      ) : (
        <TableWrapper>
          <DataTable>
            <thead>
              <tr>
                <Th>Subject</Th>
                <Th>Customer</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                <Th>Updated</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((tkt) => (
                <tr key={tkt.id} className="hover:bg-surface-hover/50">
                  <Td>
                    <p className="font-semibold text-white">{tkt.subject}</p>
                    <p className="text-xs capitalize text-text-secondary">{tkt.category}</p>
                  </Td>
                  <Td className="text-xs text-text-secondary">{tkt.customerEmail}</Td>
                  <Td>
                    <Badge
                      variant={
                        tkt.priority === 'high' ? 'danger' : tkt.priority === 'medium' ? 'warning' : 'default'
                      }
                    >
                      {tkt.priority}
                    </Badge>
                  </Td>
                  <Td>
                    <Badge variant={tkt.status === 'resolved' ? 'success' : 'secondary'}>{tkt.status}</Badge>
                  </Td>
                  <Td className="text-xs text-text-secondary">{formatDateTime(tkt.updatedAt)}</Td>
                  <Td className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setActiveTicketId(tkt.id);
                        setNextStatus(tkt.status);
                      }}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Open Thread
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </TableWrapper>
      )}

      <Modal
        open={Boolean(activeTicket)}
        onClose={() => setActiveTicketId(null)}
        title={activeTicket?.subject ?? 'Ticket Thread'}
        description={`Customer: ${activeTicket?.customerEmail ?? ''}`}
        maxWidthClass="max-w-2xl"
      >
        {activeTicket ? (
          <div className="space-y-4">
            <div className="space-y-2.5">
              {activeTicket.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl border p-3.5 text-xs ${
                    msg.senderRole === 'admin'
                      ? 'border-primary/40 bg-primary/10'
                      : 'border-border bg-canvas-elevated'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{msg.senderName}</span>
                    <span className="text-text-muted">{formatDateTime(msg.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-text-secondary">{msg.body}</p>
                </div>
              ))}
            </div>

            <form onSubmit={handleSendReply} className="space-y-3 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-text-secondary">Update Status with Reply:</span>
                <Select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as SupportTicketDto['status'])}
                  className="h-8 w-44 text-xs"
                >
                  <option value="open">open</option>
                  <option value="in_progress">in_progress</option>
                  <option value="waiting_customer">waiting_customer</option>
                  <option value="resolved">resolved</option>
                  <option value="closed">closed</option>
                </Select>
              </div>
              <Textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Write an administrator response..."
              />
              <div className="flex justify-end">
                <Button type="submit" variant="primary" size="sm">
                  Send Reply
                </Button>
              </div>
            </form>
          </div>
        ) : null}
      </Modal>
    </AdminShell>
  );
}
