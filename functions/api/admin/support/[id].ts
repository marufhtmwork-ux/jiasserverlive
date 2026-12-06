import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { supportReplySchema, validateWith } from '../../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const ticketId = String(ctx.params.id ?? '');
  const body = validateWith(supportReplySchema, await parseJsonBody(ctx.request));

  const existing = await ctx.env.DB.prepare('SELECT id FROM support_tickets WHERE id = ? LIMIT 1')
    .bind(ticketId)
    .first<{ id: string }>();
  if (!existing) {
    throw new ApiException(404, 'VALIDATION_ERROR', 'Support ticket not found.');
  }

  const nowIso = new Date().toISOString();
  const msgId = `msg_${crypto.randomUUID()}`;

  await ctx.env.DB.batch([
    ctx.env.DB.prepare(
      `INSERT INTO support_messages (id, ticket_id, sender_id, sender_role, body, created_at)
       VALUES (?, ?, ?, 'admin', ?, ?)`,
    ).bind(msgId, ticketId, auth.user.id, body.body, nowIso),
    ctx.env.DB.prepare(
      `UPDATE support_tickets
       SET status = COALESCE(?, status), assigned_admin_id = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(body.status ?? null, auth.user.id, nowIso, ticketId),
  ]);

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.support_reply',
    targetType: 'support_ticket',
    targetId: ticketId,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ messageId: msgId, updatedAt: nowIso }, ctx.data.requestId, 201);
};
