import { writeAuditLog } from '../../_lib/audit';
import { requireAuth } from '../../_lib/auth';
import { clearSessionCookie } from '../../_lib/cookies';
import { getClientIp, jsonOk } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { request, env } = ctx;
  const auth = await requireAuth(request, env, { requireCsrf: true });
  const nowIso = new Date().toISOString();

  await env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?')
    .bind(nowIso, auth.sessionId)
    .run();

  await writeAuditLog(env, {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'auth.logout',
    targetType: 'session',
    targetId: auth.sessionId,
    ipAddress: getClientIp(request),
  });

  return jsonOk(null, ctx.data.requestId, 200, {
    'Set-Cookie': clearSessionCookie(request),
  });
};
