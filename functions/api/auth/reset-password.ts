import { writeAuditLog } from '../../_lib/audit';
import { hashPassword, requireSecret, sha256Hex } from '../../_lib/crypto';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { enforceRateLimit } from '../../_lib/rate-limit';
import type { AppPagesContext } from '../../_lib/types';
import { resetPasswordSchema, validateWith } from '../../_lib/validation';

interface ResetTokenRow {
  id: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
}

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { request, env } = ctx;
  const ip = getClientIp(request);

  await enforceRateLimit(env, {
    bucketPrefix: 'auth:reset',
    identifier: ip,
    maxAttempts: 10,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const body = validateWith(resetPasswordSchema, await parseJsonBody(request));
  const tokenHash = await sha256Hex(body.token);
  const nowIso = new Date().toISOString();

  const tokenRow = await env.DB.prepare(
    `SELECT id, user_id, expires_at, used_at
     FROM auth_tokens
     WHERE token_hash = ? AND token_type = 'password_reset'
     LIMIT 1`,
  )
    .bind(tokenHash)
    .first<ResetTokenRow>();

  if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= nowIso) {
    throw new ApiException(400, 'AUTH_TOKEN_EXPIRED', 'Password reset token is invalid or expired.');
  }

  const pepper = requireSecret(env.PASSWORD_PEPPER, 'PASSWORD_PEPPER', env);
  const { hashHex, saltHex, algorithm } = await hashPassword(body.newPassword, pepper);

  await env.DB.batch([
    env.DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(
      nowIso,
      tokenRow.id,
    ),
    env.DB.prepare(
      `UPDATE users
       SET password_hash = ?, password_salt = ?, password_algorithm = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(hashHex, saltHex, algorithm, nowIso, tokenRow.user_id),
    env.DB.prepare(
      'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
    ).bind(nowIso, tokenRow.user_id),
  ]);

  await writeAuditLog(env, {
    actorUserId: tokenRow.user_id,
    actorType: 'customer',
    action: 'auth.reset_password',
    targetType: 'user',
    targetId: tokenRow.user_id,
    metadata: { sessionsRevoked: true },
    ipAddress: ip,
  });

  return jsonOk({ reset: true }, ctx.data.requestId);
};
