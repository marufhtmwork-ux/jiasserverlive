import { writeAuditLog } from '../../_lib/audit';
import { sha256Hex } from '../../_lib/crypto';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { enforceRateLimit } from '../../_lib/rate-limit';
import type { AppPagesContext } from '../../_lib/types';
import { validateWith, verifyEmailSchema } from '../../_lib/validation';

interface AuthTokenRow {
  id: string;
  user_id: string;
  token_type: string;
  expires_at: string;
  used_at: string | null;
}

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { request, env } = ctx;
  const ip = getClientIp(request);

  await enforceRateLimit(env, {
    bucketPrefix: 'auth:verify',
    identifier: ip,
    maxAttempts: 15,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const body = validateWith(verifyEmailSchema, await parseJsonBody(request));
  const tokenHash = await sha256Hex(body.token);
  const nowIso = new Date().toISOString();

  const tokenRow = await env.DB.prepare(
    `SELECT id, user_id, token_type, expires_at, used_at
     FROM auth_tokens
     WHERE token_hash = ? AND token_type = 'email_verify'
     LIMIT 1`,
  )
    .bind(tokenHash)
    .first<AuthTokenRow>();

  if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= nowIso) {
    throw new ApiException(400, 'AUTH_TOKEN_EXPIRED', 'Verification token is invalid or expired.');
  }

  await env.DB.batch([
    env.DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(
      nowIso,
      tokenRow.id,
    ),
    env.DB.prepare(
      `UPDATE users SET email_verified = 1, email_verified_at = COALESCE(email_verified_at, ?), updated_at = ?
       WHERE id = ?`,
    ).bind(nowIso, nowIso, tokenRow.user_id),
  ]);

  await writeAuditLog(env, {
    actorUserId: tokenRow.user_id,
    actorType: 'customer',
    action: 'auth.verify_email',
    targetType: 'user',
    targetId: tokenRow.user_id,
    ipAddress: ip,
  });

  return jsonOk({ verified: true }, ctx.data.requestId);
};
