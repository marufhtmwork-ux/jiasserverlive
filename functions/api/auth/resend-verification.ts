import { randomTokenHex, sha256Hex } from '../../_lib/crypto';
import { sendVerificationEmail } from '../../_lib/email';
import { getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { enforceRateLimit } from '../../_lib/rate-limit';
import type { AppPagesContext } from '../../_lib/types';
import { forgotPasswordSchema, validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { request, env } = ctx;
  const ip = getClientIp(request);

  await enforceRateLimit(env, {
    bucketPrefix: 'auth:resend-verify',
    identifier: ip,
    maxAttempts: 5,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const body = validateWith(forgotPasswordSchema, await parseJsonBody(request));
  const email = body.email.toLowerCase();

  const user = await env.DB.prepare(
    'SELECT id, email_verified, account_status FROM users WHERE email = ? LIMIT 1',
  )
    .bind(email)
    .first<{ id: string; email_verified: number; account_status: string }>();

  let emailDeliveryMode: string = env.EMAIL_PROVIDER ?? 'unconfigured';
  if (user && user.account_status === 'active' && user.email_verified === 0) {
    const rawToken = randomTokenHex(32);
    const tokenHash = await sha256Hex(rawToken);
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresIso = new Date(now.getTime() + 24 * 3600 * 1000).toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND token_type = 'email_verify' AND used_at IS NULL`,
      ).bind(nowIso, user.id),
      env.DB.prepare(
        `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at, used_at, created_at)
         VALUES (?, ?, 'email_verify', ?, ?, NULL, ?)`,
      ).bind(`tok_${crypto.randomUUID()}`, user.id, tokenHash, expiresIso, nowIso),
    ]);

    const origin = env.APP_ORIGIN || new URL(request.url).origin;
    const verifyUrl = `${origin}/auth/verify-email/?token=${encodeURIComponent(rawToken)}`;
    const sent = await sendVerificationEmail(env, email, verifyUrl);
    emailDeliveryMode = sent.mode;
  }

  return jsonOk(
    {
      accepted: true,
      emailDeliveryMode,
      message: 'If an unverified account exists for this email, a new verification link has been prepared.',
    },
    ctx.data.requestId,
  );
};
