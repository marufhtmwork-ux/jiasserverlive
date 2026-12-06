import { writeAuditLog } from '../../../_lib/audit';
import { requireAuth } from '../../../_lib/auth';
import { generateFormattedLicenseKey, hmacSha256Hex, requireSecret } from '../../../_lib/crypto';
import { ApiException, getClientIp, jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  if (ctx.env.FREE_ACCESS_MODE !== 'true') {
    throw new ApiException(
      403,
      'AUTH_FORBIDDEN',
      'Free beta license self-claim is currently closed. Select a paid plan or claim an issued key.',
    );
  }

  const auth = await requireAuth(ctx.request, ctx.env, {
    requireCsrf: true,
    requireVerifiedEmail: true,
  });

  // Prevent unlimited license farming: allow 1 active/pending free beta license per customer account
  const existing = await ctx.env.DB.prepare(
    `SELECT id FROM licenses
     WHERE user_id = ? AND status IN ('active', 'pending')
     LIMIT 1`,
  )
    .bind(auth.user.id)
    .first<{ id: string }>();

  if (existing) {
    throw new ApiException(
      409,
      'VALIDATION_ERROR',
      'Your account already has an active license. Copy your bound key or manage devices.',
    );
  }

  // Prefer Pro plan (3 devices) during Free Testing, fall back to any active plan
  const plan = await ctx.env.DB.prepare(
    `SELECT id, name, default_max_devices
     FROM plans
     WHERE is_active = 1
     ORDER BY CASE WHEN id = 'plan_pro' THEN 0 ELSE 1 END, price_cents DESC
     LIMIT 1`,
  ).first<{ id: string; name: string; default_max_devices: number }>();

  if (!plan) {
    throw new ApiException(500, 'INTERNAL_ERROR', 'No active plan found in database.');
  }

  const secret = requireSecret(ctx.env.LICENSE_HMAC_SECRET, 'LICENSE_HMAC_SECRET', ctx.env);
  const { plaintextKey, maskedKey } = generateFormattedLicenseKey();
  const keyHash = await hmacSha256Hex(secret, plaintextKey);

  const licenseId = `lic_${crypto.randomUUID()}`;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + 90 * 86_400_000).toISOString();
  const maxDevices = Math.max(3, plan.default_max_devices);

  await ctx.env.DB.prepare(
    `INSERT INTO licenses (
       id, license_key_hash, license_key_masked, user_id, subscription_id, plan_id,
       status, max_devices, issued_by, issued_at, expires_at, notes, created_at, updated_at
     ) VALUES (?, ?, ?, ?, NULL, ?, 'active', ?, NULL, ?, ?, ?, ?, ?)`,
  )
    .bind(
      licenseId,
      keyHash,
      maskedKey,
      auth.user.id,
      plan.id,
      maxDevices,
      nowIso,
      expiresAtIso,
      'Self-claimed Free Open Beta Testing License (90 days)',
      nowIso,
      nowIso,
    )
    .run();

  await writeAuditLog(envSafe(ctx), {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'license.claim_free_beta',
    targetType: 'license',
    targetId: licenseId,
    metadata: { maskedKey, planId: plan.id, maxDevices },
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk(
    {
      plaintextKey,
      license: {
        id: licenseId,
        licenseKeyMasked: maskedKey,
        userId: auth.user.id,
        planId: plan.id,
        planName: `${plan.name} (Free Beta)`,
        status: 'active',
        maxDevices,
        activeDevicesCount: 0,
        issuedAt: nowIso,
        expiresAt: expiresAtIso,
      },
    },
    ctx.data.requestId,
    201,
  );
};

function envSafe(ctx: AppPagesContext) {
  return ctx.env;
}
