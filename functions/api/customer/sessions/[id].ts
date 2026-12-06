import { writeAuditLog } from '../../../_lib/audit';
import { requireAuth } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestDelete: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: true });
  const sessionId = String(ctx.params.id ?? '');

  if (!sessionId) {
    throw new ApiException(400, 'VALIDATION_ERROR', 'Session ID required.');
  }
  if (sessionId === auth.sessionId) {
    throw new ApiException(400, 'VALIDATION_ERROR', 'Use logout to end the current session.');
  }

  const nowIso = new Date().toISOString();
  const res = await ctx.env.DB.prepare(
    'UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
  )
    .bind(nowIso, sessionId, auth.user.id)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    throw new ApiException(404, 'AUTH_UNAUTHORIZED', 'Session not found.');
  }

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'customer.session_revoke',
    targetType: 'session',
    targetId: sessionId,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ revoked: true, sessionId }, ctx.data.requestId);
};
