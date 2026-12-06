import { writeAuditLog } from '../../../_lib/audit';
import { requireAuth } from '../../../_lib/auth';
import { getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { supportCreateTicketSchema, validateWith } from '../../../_lib/validation';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: false });

  const ticketsRes = await ctx.env.DB.prepare(
    `SELECT id, subject, category, priority, status, created_at, updated_at
     FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC`,
  )
    .bind(auth.user.id)
    .all<Record<string, unknown>>();

  return jsonOk({ tickets: ticketsRes.results ?? [] }, ctx.data.requestId);
};

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: true });
  const body = validateWith(supportCreateTicketSchema, await parseJsonBody(ctx.request));

  const ticketId = `tkt_${crypto.randomUUID()}`;
  const msgId = `msg_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await ctx.env.DB.batch([
    ctx.env.DB.prepare(
      `INSERT INTO support_tickets (id, user_id, subject, category, priority, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`,
    ).bind(ticketId, auth.user.id, body.subject, body.category, body.priority, nowIso, nowIso),
    ctx.env.DB.prepare(
      `INSERT INTO support_messages (id, ticket_id, sender_id, sender_role, body, created_at)
       VALUES (?, ?, ?, 'customer', ?, ?)`,
    ).bind(msgId, ticketId, auth.user.id, body.body, nowIso),
  ]);

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'support.ticket_create',
    targetType: 'support_ticket',
    targetId: ticketId,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ ticketId, status: 'open' }, ctx.data.requestId, 201);
};
