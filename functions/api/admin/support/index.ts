import type { SupportTicketDto } from '../../../../packages/contracts/src/cloud';
import { requireAdmin } from '../../../_lib/auth';
import { jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const ticketsRes = await ctx.env.DB.prepare(
    `SELECT t.id, t.user_id, u.email AS customer_email, t.subject, t.category,
            t.priority, t.status, t.created_at, t.updated_at
     FROM support_tickets t
     INNER JOIN users u ON u.id = t.user_id
     ORDER BY t.updated_at DESC LIMIT 100`,
  ).all<Record<string, unknown>>();

  const ticketRows = ticketsRes.results ?? [];
  const tickets: SupportTicketDto[] = [];

  for (const row of ticketRows) {
    const msgsRes = await ctx.env.DB.prepare(
      `SELECT m.id, m.sender_role, u.full_name AS sender_name, m.body, m.created_at
       FROM support_messages m
       INNER JOIN users u ON u.id = m.sender_id
       WHERE m.ticket_id = ?
       ORDER BY m.created_at ASC`,
    )
      .bind(String(row.id))
      .all<Record<string, unknown>>();

    tickets.push({
      id: String(row.id),
      userId: String(row.user_id),
      customerEmail: String(row.customer_email),
      subject: String(row.subject),
      category: row.category as SupportTicketDto['category'],
      priority: row.priority as SupportTicketDto['priority'],
      status: row.status as SupportTicketDto['status'],
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      messages: (msgsRes.results ?? []).map((m) => ({
        id: String(m.id),
        senderRole: m.sender_role as 'customer' | 'admin',
        senderName: String(m.sender_name),
        body: String(m.body),
        createdAt: String(m.created_at),
      })),
    });
  }

  return jsonOk({ tickets }, ctx.data.requestId);
};
