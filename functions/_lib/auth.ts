import type { CloudUser } from '../../packages/contracts/src/cloud';
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, parseCookieHeader } from './cookies';
import { constantTimeEqualStrings, randomTokenHex, sha256Hex } from './crypto';
import { ApiException } from './http';
import type { Env } from './types';

export interface AuthenticatedContext {
  user: CloudUser;
  sessionId: string;
  csrfSecret: string;
  expiresAt: string;
}

interface SessionQueryRow {
  session_id: string;
  csrf_secret: string;
  expires_at: string;
  revoked_at: string | null;
  last_seen_at: string;
  user_id: string;
  email: string;
  full_name: string;
  role: 'customer' | 'admin';
  account_status: 'active' | 'suspended';
  email_verified: number;
  created_at: string;
}

export async function createUserSession(
  env: Env,
  params: {
    userId: string;
    ipAddress: string;
    userAgent: string;
  },
): Promise<{ rawToken: string; csrfSecret: string; sessionId: string; expiresAt: string }> {
  const sessionId = `sess_${crypto.randomUUID()}`;
  const rawToken = randomTokenHex(32);
  const tokenHash = await sha256Hex(rawToken);
  const csrfSecret = randomTokenHex(24);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();

  await env.DB.prepare(
    `INSERT INTO sessions (
       id, user_id, token_hash, csrf_secret, ip_address, user_agent,
       expires_at, revoked_at, last_seen_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  )
    .bind(
      sessionId,
      params.userId,
      tokenHash,
      csrfSecret,
      params.ipAddress,
      params.userAgent.slice(0, 240),
      expiresAt,
      nowIso,
      nowIso,
    )
    .run();

  return { rawToken, csrfSecret, sessionId, expiresAt };
}

export async function resolveSession(
  request: Request,
  env: Env,
): Promise<AuthenticatedContext | null> {
  const cookies = parseCookieHeader(request.headers.get('Cookie'));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();

  const row = await env.DB.prepare(
    `SELECT
       s.id AS session_id,
       s.csrf_secret,
       s.expires_at,
       s.revoked_at,
       s.last_seen_at,
       u.id AS user_id,
       u.email,
       u.full_name,
       u.role,
       u.account_status,
       u.email_verified,
       u.created_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?
     LIMIT 1`,
  )
    .bind(tokenHash)
    .first<SessionQueryRow>();

  if (!row) return null;
  if (row.revoked_at !== null) return null;
  if (row.expires_at <= nowIso) return null;
  if (row.account_status !== 'active') return null;

  // Throttle session last_seen_at writes to once every 60s.
  if (Date.now() - new Date(row.last_seen_at).getTime() > 60_000) {
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?')
      .bind(nowIso, row.session_id)
      .run();
  }

  return {
    sessionId: row.session_id,
    csrfSecret: row.csrf_secret,
    expiresAt: row.expires_at,
    user: {
      id: row.user_id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
      accountStatus: row.account_status,
      emailVerified: row.email_verified === 1,
      createdAt: row.created_at,
    },
  };
}

export function verifyOriginHeader(request: Request, env: Env): void {
  const origin = request.headers.get('Origin');
  const reqOrigin = new URL(request.url).origin;
  const allowedOrigins = new Set<string>([reqOrigin]);
  if (env.APP_ORIGIN) allowedOrigins.add(env.APP_ORIGIN);
  if (env.ENVIRONMENT === 'local' || env.ENVIRONMENT === 'test') {
    allowedOrigins.add('http://localhost:3000');
    allowedOrigins.add('http://localhost:8788');
    allowedOrigins.add('http://127.0.0.1:8788');
    allowedOrigins.add('http://127.0.0.1:3000');
  }

  if (origin && !allowedOrigins.has(origin)) {
    throw new ApiException(403, 'AUTH_CSRF_BLOCKED', 'Cross-origin mutation request blocked.');
  }

  if (!origin) {
    const referer = request.headers.get('Referer');
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!allowedOrigins.has(refOrigin)) {
          throw new ApiException(403, 'AUTH_CSRF_BLOCKED', 'Invalid Referer origin.');
        }
      } catch (err) {
        if (err instanceof ApiException) throw err;
        throw new ApiException(403, 'AUTH_CSRF_BLOCKED', 'Malformed Referer header.');
      }
    }
  }
}

export function verifyCsrfHeader(request: Request, auth: AuthenticatedContext): void {
  const headerToken = request.headers.get('X-CSRF-Token');
  if (!headerToken || !constantTimeEqualStrings(headerToken, auth.csrfSecret)) {
    throw new ApiException(403, 'AUTH_CSRF_BLOCKED', 'Missing or invalid CSRF token.');
  }
}

export async function requireAuth(
  request: Request,
  env: Env,
  options: { requireCsrf?: boolean; requireVerifiedEmail?: boolean } = {},
): Promise<AuthenticatedContext> {
  const auth = await resolveSession(request, env);
  if (!auth) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Authentication session required.');
  }

  const method = request.method.toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  if (isMutation && options.requireCsrf !== false) {
    verifyOriginHeader(request, env);
    verifyCsrfHeader(request, auth);
  }

  if (options.requireVerifiedEmail && !auth.user.emailVerified) {
    throw new ApiException(
      403,
      'AUTH_EMAIL_UNVERIFIED',
      'Verify your email address before performing this action.',
    );
  }

  return auth;
}

export async function requireAdmin(
  request: Request,
  env: Env,
): Promise<AuthenticatedContext> {
  const auth = await requireAuth(request, env, { requireCsrf: true });
  if (auth.user.role !== 'admin') {
    throw new ApiException(403, 'AUTH_FORBIDDEN', 'Administrator privileges required.');
  }
  return auth;
}
