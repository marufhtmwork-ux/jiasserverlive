import type { UserSessionRecord } from '../../../../packages/contracts/src/cloud';
import { requireAuth } from '../../../_lib/auth';
import { jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: false });
  const nowIso = new Date().toISOString();

  const res = await ctx.env.DB.prepare(
    `SELECT id, ip_address, user_agent, created_at, last_seen_at
     FROM sessions
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
     ORDER BY last_seen_at DESC`,
  )
    .bind(auth.user.id, nowIso)
    .all<Record<string, unknown>>();

  const sessions: UserSessionRecord[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    ipAddress: r.ip_address ? String(r.ip_address) : '—',
    userAgent: r.user_agent ? String(r.user_agent) : 'Unknown',
    createdAt: String(r.created_at),
    lastSeenAt: String(r.last_seen_at),
    isCurrent: String(r.id) === auth.sessionId,
  }));

  return jsonOk({ sessions }, ctx.data.requestId);
};
