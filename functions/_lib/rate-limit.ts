import type { Env } from './types';
import { ApiException } from './http';

export interface RateLimitRule {
  bucketPrefix: string;
  identifier: string;
  maxAttempts: number;
  windowSeconds: number;
  blockSeconds: number;
}

export async function enforceRateLimit(env: Env, rule: RateLimitRule): Promise<void> {
  const key = `${rule.bucketPrefix}:${rule.identifier.toLowerCase()}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const existing = await env.DB.prepare(
    'SELECT attempt_count, window_started_at, blocked_until FROM rate_limits WHERE bucket_key = ?',
  )
    .bind(key)
    .first<{ attempt_count: number; window_started_at: string; blocked_until: string | null }>();

  if (existing?.blocked_until && existing.blocked_until > nowIso) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((new Date(existing.blocked_until).getTime() - nowMs) / 1000),
    );
    throw new ApiException(
      429,
      'RATE_LIMITED',
      `Too many attempts. Try again in ${retryAfterSec} seconds.`,
      { retryAfterSeconds: retryAfterSec },
    );
  }

  const windowStartMs = existing ? new Date(existing.window_started_at).getTime() : 0;
  const windowExpired = !existing || nowMs - windowStartMs >= rule.windowSeconds * 1000;

  if (windowExpired) {
    await env.DB.prepare(
      `INSERT INTO rate_limits (bucket_key, attempt_count, window_started_at, blocked_until, updated_at)
       VALUES (?, 1, ?, NULL, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         attempt_count = 1,
         window_started_at = excluded.window_started_at,
         blocked_until = NULL,
         updated_at = excluded.updated_at`,
    )
      .bind(key, nowIso, nowIso)
      .run();
    return;
  }

  const nextCount = existing.attempt_count + 1;
  const blockedUntil =
    nextCount > rule.maxAttempts
      ? new Date(nowMs + rule.blockSeconds * 1000).toISOString()
      : null;

  await env.DB.prepare(
    'UPDATE rate_limits SET attempt_count = ?, blocked_until = ?, updated_at = ? WHERE bucket_key = ?',
  )
    .bind(nextCount, blockedUntil, nowIso, key)
    .run();

  if (nextCount > rule.maxAttempts) {
    throw new ApiException(
      429,
      'RATE_LIMITED',
      `Rate limit exceeded. Try again in ${rule.blockSeconds} seconds.`,
      { retryAfterSeconds: rule.blockSeconds },
    );
  }
}

export async function clearRateLimit(env: Env, bucketPrefix: string, identifier: string): Promise<void> {
  await env.DB.prepare('DELETE FROM rate_limits WHERE bucket_key = ?')
    .bind(`${bucketPrefix}:${identifier.toLowerCase()}`)
    .run();
}
