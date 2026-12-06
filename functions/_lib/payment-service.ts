import { z } from 'zod';
import { writeAuditLog } from './audit';
import {
  constantTimeEqualStrings,
  generateFormattedLicenseKey,
  hmacSha256Hex,
  requireSecret,
} from './crypto';
import { ApiException } from './http';
import type { Env } from './types';

export const paymentWebhookPayloadSchema = z.object({
  externalEventId: z.string().trim().min(6).max(128),
  provider: z.enum(['stripe', 'paddle', 'lemonsqueezy', 'manual_gateway']).default('stripe'),
  eventType: z.enum(['payment.succeeded', 'payment.refunded', 'payment.failed']),
  userEmail: z.string().trim().email().max(254),
  planId: z.string().trim().min(2).max(64),
  amountCents: z.number().int().nonnegative().max(100_000_000),
  currency: z.string().trim().toUpperCase().length(3).default('USD'),
  billingInterval: z.enum(['monthly', 'yearly']).default('monthly'),
});

export type PaymentWebhookPayload = z.infer<typeof paymentWebhookPayloadSchema>;

export interface PaymentWebhookResult {
  processed: boolean;
  deduplicated: boolean;
  paymentId: string;
  subscriptionId: string | null;
  licenseId: string | null;
  licenseMasked: string | null;
  status: string;
}

const REPLAY_TOLERANCE_SECONDS = 300;

/**
 * Verifies an HMAC-SHA256 webhook signature header in `t=<unixSeconds>,v1=<hexSignature>` format.
 * Fails closed whenever PAYMENT_WEBHOOK_SECRET is unconfigured.
 */
export async function verifyPaymentWebhookSignature(
  env: Env,
  rawBody: string,
  signatureHeader: string | null,
  nowEpochSeconds = Math.floor(Date.now() / 1000),
): Promise<void> {
  const secret = env.PAYMENT_WEBHOOK_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new ApiException(
      503,
      'VALIDATION_ERROR',
      'Payment webhook provider is pending configuration (PAYMENT_WEBHOOK_SECRET not configured).',
    );
  }

  if (!signatureHeader || !signatureHeader.trim()) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Missing payment webhook signature header.');
  }

  const parts = new Map<string, string>();
  for (const segment of signatureHeader.split(',')) {
    const eq = segment.indexOf('=');
    if (eq > 0) {
      parts.set(segment.slice(0, eq).trim(), segment.slice(eq + 1).trim());
    }
  }

  const timestampRaw = parts.get('t');
  const v1 = parts.get('v1')?.toLowerCase();
  const timestamp = timestampRaw ? Number.parseInt(timestampRaw, 10) : Number.NaN;

  if (!Number.isFinite(timestamp) || !v1 || !/^[a-f0-9]{64}$/.test(v1)) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Malformed payment webhook signature header.');
  }

  if (Math.abs(nowEpochSeconds - timestamp) > REPLAY_TOLERANCE_SECONDS) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Payment webhook signature timestamp outside replay window.');
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedHex = (await hmacSha256Hex(secret, signedPayload)).toLowerCase();
  if (!constantTimeEqualStrings(expectedHex, v1)) {
    throw new ApiException(401, 'AUTH_UNAUTHORIZED', 'Invalid payment webhook signature.');
  }
}

export async function processVerifiedPaymentWebhook(
  env: Env,
  payload: PaymentWebhookPayload,
  clientIp: string | null,
): Promise<PaymentWebhookResult> {
  // 1. Strict idempotency check: reject duplicate external_event_id before issuing any license or subscription.
  const existing = await env.DB.prepare(
    `SELECT p.id, p.subscription_id, p.status,
            (SELECT l.id FROM licenses l WHERE l.subscription_id = p.subscription_id LIMIT 1) AS license_id,
            (SELECT l.license_key_masked FROM licenses l WHERE l.subscription_id = p.subscription_id LIMIT 1) AS license_key_masked
     FROM payments p
     WHERE p.external_event_id = ?
     LIMIT 1`,
  )
    .bind(payload.externalEventId)
    .first<{
      id: string;
      subscription_id: string | null;
      status: string;
      license_id: string | null;
      license_key_masked: string | null;
    }>();

  if (existing) {
    return {
      processed: false,
      deduplicated: true,
      paymentId: existing.id,
      subscriptionId: existing.subscription_id,
      licenseId: existing.license_id,
      licenseMasked: existing.license_key_masked,
      status: existing.status,
    };
  }

  const user = await env.DB.prepare('SELECT id, account_status FROM users WHERE email = ? LIMIT 1')
    .bind(payload.userEmail.toLowerCase())
    .first<{ id: string; account_status: string }>();

  if (!user) {
    throw new ApiException(404, 'VALIDATION_ERROR', 'Payment customer account was not found.');
  }

  const plan = await env.DB.prepare(
    'SELECT id, name, default_max_devices, is_active FROM plans WHERE id = ? LIMIT 1',
  )
    .bind(payload.planId)
    .first<{ id: string; name: string; default_max_devices: number; is_active: number }>();

  if (!plan || plan.is_active !== 1) {
    throw new ApiException(404, 'VALIDATION_ERROR', 'Referenced payment plan does not exist or is inactive.');
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const paymentId = `pay_${crypto.randomUUID()}`;

  if (payload.eventType === 'payment.failed') {
    await env.DB.prepare(
      `INSERT INTO payments (id, user_id, subscription_id, plan_id, provider, external_event_id, amount_cents, currency, status, metadata_json, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'failed', ?, ?)`,
    )
      .bind(
        paymentId,
        user.id,
        plan.id,
        payload.provider,
        payload.externalEventId,
        payload.amountCents,
        payload.currency,
        JSON.stringify({ billingInterval: payload.billingInterval }),
        nowIso,
      )
      .run();

    return {
      processed: true,
      deduplicated: false,
      paymentId,
      subscriptionId: null,
      licenseId: null,
      licenseMasked: null,
      status: 'failed',
    };
  }

  if (payload.eventType === 'payment.refunded') {
    const priorSub = await env.DB.prepare(
      `SELECT id FROM subscriptions WHERE user_id = ? AND plan_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(user.id, plan.id)
      .first<{ id: string }>();

    await env.DB.prepare(
      `INSERT INTO payments (id, user_id, subscription_id, plan_id, provider, external_event_id, amount_cents, currency, status, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'refunded', ?, ?)`,
    )
      .bind(
        paymentId,
        user.id,
        priorSub?.id ?? null,
        plan.id,
        payload.provider,
        payload.externalEventId,
        payload.amountCents,
        payload.currency,
        JSON.stringify({ eventType: payload.eventType }),
        nowIso,
      )
      .run();

    let revokedLicenseId: string | null = null;
    if (priorSub) {
      await env.DB.prepare('UPDATE subscriptions SET status = ?, updated_at = ? WHERE id = ?')
        .bind('canceled', nowIso, priorSub.id)
        .run();

      const lic = await env.DB.prepare('SELECT id FROM licenses WHERE subscription_id = ? LIMIT 1')
        .bind(priorSub.id)
        .first<{ id: string }>();

      if (lic) {
        revokedLicenseId = lic.id;
        await env.DB.prepare(
          'UPDATE licenses SET status = ?, revoked_at = ?, revoke_reason = ?, updated_at = ? WHERE id = ?',
        )
          .bind('revoked', nowIso, 'Payment refunded', nowIso, lic.id)
          .run();
      }
    }

    await writeAuditLog(env, {
      actorUserId: user.id,
      actorType: 'system',
      action: 'payment.refund_processed',
      targetType: 'payment',
      targetId: paymentId,
      metadata: { externalEventId: payload.externalEventId, revokedLicenseId },
      ipAddress: clientIp,
    });

    return {
      processed: true,
      deduplicated: false,
      paymentId,
      subscriptionId: priorSub?.id ?? null,
      licenseId: revokedLicenseId,
      licenseMasked: null,
      status: 'refunded',
    };
  }

  // payment.succeeded -> Record unique payment FIRST (enforces UNIQUE external_event_id atomically).
  const durationDays = payload.billingInterval === 'yearly' ? 365 : 30;
  const periodEndIso = new Date(now.getTime() + durationDays * 86_400_000).toISOString();
  const subscriptionId = `sub_${crypto.randomUUID()}`;
  const licenseId = `lic_${crypto.randomUUID()}`;

  const licenseSecret = requireSecret(env.LICENSE_HMAC_SECRET, 'LICENSE_HMAC_SECRET', env);
  const { plaintextKey, maskedKey } = generateFormattedLicenseKey();
  const keyHash = await hmacSha256Hex(licenseSecret, plaintextKey);

  try {
    await env.DB.prepare(
      `INSERT INTO subscriptions (id, user_id, plan_id, payment_provider, external_subscription_id, status, current_period_start, current_period_end, cancel_at_period_end, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?, 0, ?, ?)`,
    )
      .bind(
        subscriptionId,
        user.id,
        plan.id,
        payload.provider,
        payload.externalEventId,
        nowIso,
        periodEndIso,
        nowIso,
        nowIso,
      )
      .run();

    await env.DB.prepare(
      `INSERT INTO payments (id, user_id, subscription_id, plan_id, provider, external_event_id, amount_cents, currency, status, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'succeeded', ?, ?)`,
    )
      .bind(
        paymentId,
        user.id,
        subscriptionId,
        plan.id,
        payload.provider,
        payload.externalEventId,
        payload.amountCents,
        payload.currency,
        JSON.stringify({ billingInterval: payload.billingInterval }),
        nowIso,
      )
      .run();
  } catch (err) {
    // Handle concurrent duplicate delivery cleanly by cleaning orphan subscription and returning existing payment.
    await env.DB.prepare('DELETE FROM subscriptions WHERE id = ?').bind(subscriptionId).run().catch(() => undefined);
    const raceWinner = await env.DB.prepare('SELECT id, subscription_id, status FROM payments WHERE external_event_id = ? LIMIT 1')
      .bind(payload.externalEventId)
      .first<{ id: string; subscription_id: string | null; status: string }>();
    if (raceWinner) {
      return {
        processed: false,
        deduplicated: true,
        paymentId: raceWinner.id,
        subscriptionId: raceWinner.subscription_id,
        licenseId: null,
        licenseMasked: null,
        status: raceWinner.status,
      };
    }
    throw err;
  }

  await env.DB.prepare(
    `INSERT INTO licenses (id, license_key_hash, license_key_masked, user_id, subscription_id, plan_id, status, max_devices, issued_by, issued_at, expires_at, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, NULL, ?, ?, ?, ?, ?)`,
  )
    .bind(
      licenseId,
      keyHash,
      maskedKey,
      user.id,
      subscriptionId,
      plan.id,
      plan.default_max_devices,
      nowIso,
      periodEndIso,
      `Issued via verified ${payload.provider} event ${payload.externalEventId}`,
      nowIso,
      nowIso,
    )
    .run();

  await writeAuditLog(env, {
    actorUserId: user.id,
    actorType: 'system',
    action: 'payment.license_issued',
    targetType: 'license',
    targetId: licenseId,
    metadata: {
      paymentId,
      subscriptionId,
      externalEventId: payload.externalEventId,
      provider: payload.provider,
    },
    ipAddress: clientIp,
  });

  return {
    processed: true,
    deduplicated: false,
    paymentId,
    subscriptionId,
    licenseId,
    licenseMasked: maskedKey,
    status: 'succeeded',
  };
}
