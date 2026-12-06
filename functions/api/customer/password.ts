import { writeAuditLog } from '../../_lib/audit';
import { requireAuth } from '../../_lib/auth';
import { hashPassword, requireSecret, verifyPassword } from '../../_lib/crypto';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';
import { passwordUpdateSchema, validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: true });
  const body = validateWith(passwordUpdateSchema, await parseJsonBody(ctx.request));
  const pepper = requireSecret(ctx.env.PASSWORD_PEPPER, 'PASSWORD_PEPPER', ctx.env);

  const row = await ctx.env.DB.prepare(
    'SELECT password_hash, password_salt FROM users WHERE id = ? LIMIT 1',
  )
    .bind(auth.user.id)
    .first<{ password_hash: string; password_salt: string }>();

  if (!row) {
    throw new ApiException(404, 'AUTH_UNAUTHORIZED', 'User record not found.');
  }

  const valid = await verifyPassword(body.currentPassword, pepper, row.password_hash, row.password_salt);
  if (!valid) {
    throw new ApiException(401, 'AUTH_INVALID_CREDENTIALS', 'Current password is incorrect.');
  }

  const next = await hashPassword(body.newPassword, pepper);
  const nowIso = new Date().toISOString();

  await ctx.env.DB.batch([
    ctx.env.DB.prepare(
      `UPDATE users
       SET password_hash = ?, password_salt = ?, password_algorithm = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(next.hashHex, next.saltHex, next.algorithm, nowIso, auth.user.id),
    ctx.env.DB.prepare(
      'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL',
    ).bind(nowIso, auth.user.id, auth.sessionId),
  ]);

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'customer.password_change',
    targetType: 'user',
    targetId: auth.user.id,
    metadata: { otherSessionsRevoked: true },
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ updated: true }, ctx.data.requestId);
};
