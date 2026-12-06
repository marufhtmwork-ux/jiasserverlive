import { writeAuditLog } from '../../_lib/audit';
import { hashPassword, randomTokenHex, requireSecret, sha256Hex } from '../../_lib/crypto';
import { sendVerificationEmail } from '../../_lib/email';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { enforceRateLimit } from '../../_lib/rate-limit';
import type { AppPagesContext } from '../../_lib/types';
import { registerSchema, validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { request, env } = ctx;
  const ip = getClientIp(request);

  await enforceRateLimit(env, {
    bucketPrefix: 'auth:register',
    identifier: ip,
    maxAttempts: 10,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const body = validateWith(registerSchema, await parseJsonBody(request));
  const email = body.email.toLowerCase();

  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ? LIMIT 1')
    .bind(email)
    .first<{ id: string }>();

  if (existing) {
    throw new ApiException(409, 'VALIDATION_ERROR', 'An account with this email already exists.');
  }

  const pepper = requireSecret(env.PASSWORD_PEPPER, 'PASSWORD_PEPPER', env);
  const { hashHex, saltHex, algorithm } = await hashPassword(body.password, pepper);

  const userId = `usr_${crypto.randomUUID()}`;
  const tokenId = `tok_${crypto.randomUUID()}`;
  const rawToken = randomTokenHex(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + 24 * 3600 * 1000).toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (
         id, email, password_hash, password_salt, password_algorithm,
         full_name, role, account_status, email_verified, email_verified_at,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'customer', 'active', 0, NULL, ?, ?)`,
    ).bind(userId, email, hashHex, saltHex, algorithm, body.fullName, nowIso, nowIso),
    env.DB.prepare(
      `INSERT INTO auth_tokens (
         id, user_id, token_type, token_hash, expires_at, used_at, created_at
       ) VALUES (?, ?, 'email_verify', ?, ?, NULL, ?)`,
    ).bind(tokenId, userId, tokenHash, expiresIso, nowIso),
  ]);

  const origin = env.APP_ORIGIN || new URL(request.url).origin;
  const verifyUrl = `${origin}/auth/verify-email/?token=${encodeURIComponent(rawToken)}`;
  const emailResult = await sendVerificationEmail(env, email, verifyUrl);

  // During initial free beta when outbound email is still unconfigured, verify account immediately
  // so testers can sign in without external SMTP/Resend delivery. Local dev-outbox & Resend keep full verify flow.
  const autoVerified = env.FREE_ACCESS_MODE === 'true' && emailResult.mode === 'unconfigured';
  if (autoVerified) {
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET email_verified = 1, email_verified_at = ?, updated_at = ? WHERE id = ?').bind(
        nowIso,
        nowIso,
        userId,
      ),
      env.DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').bind(nowIso, tokenId),
    ]);
  }

  await writeAuditLog(env, {
    actorUserId: userId,
    actorType: 'customer',
    action: 'auth.register',
    targetType: 'user',
    targetId: userId,
    metadata: { emailDeliveryMode: emailResult.mode, delivered: emailResult.delivered, autoVerified },
    ipAddress: ip,
    userAgent: request.headers.get('User-Agent'),
  });

  return jsonOk(
    {
      email,
      emailVerified: autoVerified,
      emailDeliveryMode: emailResult.mode,
      emailDelivered: emailResult.delivered,
      message: autoVerified
        ? 'Free Beta account ready! You can sign in immediately and claim your free license key.'
        : emailResult.delivered
          ? 'Account registered. Check your email for a verification link.'
          : 'Account registered, but production email delivery is pending configuration.',
    },
    ctx.data.requestId,
    201,
  );
};
