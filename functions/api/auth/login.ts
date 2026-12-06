import { writeAuditLog } from '../../_lib/audit';
import { createUserSession, verifyOriginHeader } from '../../_lib/auth';
import { buildSessionCookie } from '../../_lib/cookies';
import { requireSecret, verifyPassword } from '../../_lib/crypto';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { clearRateLimit, enforceRateLimit } from '../../_lib/rate-limit';
import type { AppPagesContext } from '../../_lib/types';
import { loginSchema, validateWith } from '../../_lib/validation';

interface UserAuthRow {
  id: string;
  email: string;
  password_hash: string;
  password_salt: string;
  full_name: string;
  role: 'customer' | 'admin';
  account_status: 'active' | 'suspended';
  email_verified: number;
  created_at: string;
}

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const { request, env } = ctx;
  const ip = getClientIp(request);

  verifyOriginHeader(request, env);

  await enforceRateLimit(env, {
    bucketPrefix: 'auth:login-ip',
    identifier: ip,
    maxAttempts: 15,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const body = validateWith(loginSchema, await parseJsonBody(request));
  const email = body.email.toLowerCase();

  await enforceRateLimit(env, {
    bucketPrefix: 'auth:login-email',
    identifier: `${ip}:${email}`,
    maxAttempts: 5,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const pepper = requireSecret(env.PASSWORD_PEPPER, 'PASSWORD_PEPPER', env);
  const user = await env.DB.prepare(
    `SELECT id, email, password_hash, password_salt, full_name, role,
            account_status, email_verified, created_at
     FROM users WHERE email = ? LIMIT 1`,
  )
    .bind(email)
    .first<UserAuthRow>();

  // Always run password verification timing path even when user is absent
  const valid = user
    ? await verifyPassword(body.password, pepper, user.password_hash, user.password_salt)
    : await verifyPassword(body.password, pepper, '0'.repeat(64), '0'.repeat(32)).then(() => false);

  if (!user || !valid) {
    throw new ApiException(401, 'AUTH_INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (user.account_status !== 'active') {
    throw new ApiException(403, 'AUTH_FORBIDDEN', 'This account has been suspended.');
  }

  if (user.email_verified !== 1) {
    throw new ApiException(
      403,
      'AUTH_EMAIL_UNVERIFIED',
      'Email verification required before signing in.',
    );
  }

  await clearRateLimit(env, 'auth:login-email', `${ip}:${email}`);

  const session = await createUserSession(env, {
    userId: user.id,
    ipAddress: ip,
    userAgent: request.headers.get('User-Agent') ?? 'Unknown',
  });

  await writeAuditLog(env, {
    actorUserId: user.id,
    actorType: user.role,
    action: 'auth.login',
    targetType: 'session',
    targetId: session.sessionId,
    ipAddress: ip,
    userAgent: request.headers.get('User-Agent'),
  });

  const cookieHeader = buildSessionCookie(session.rawToken, request);
  return jsonOk(
    {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        accountStatus: user.account_status,
        emailVerified: true,
        createdAt: user.created_at,
      },
      csrfToken: session.csrfSecret,
      expiresAt: session.expiresAt,
    },
    ctx.data.requestId,
    200,
    { 'Set-Cookie': cookieHeader },
  );
};
