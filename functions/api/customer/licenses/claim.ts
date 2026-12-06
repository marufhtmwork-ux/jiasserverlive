import { writeAuditLog } from '../../../_lib/audit';
import { requireAuth } from '../../../_lib/auth';
import { hmacSha256Hex, normalizeLicenseKey, requireSecret } from '../../../_lib/crypto';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import { evaluateLicenseUsability, findLicenseByKey } from '../../../_lib/license-service';
import type { AppPagesContext } from '../../../_lib/types';
import { claimLicenseSchema, validateWith } from '../../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, {
    requireCsrf: true,
    requireVerifiedEmail: true,
  });
  const body = validateWith(claimLicenseSchema, await parseJsonBody(ctx.request));

  const license = await findLicenseByKey(ctx.env, body.licenseKey);
  if (!license) {
    throw new ApiException(404, 'LIC_NOT_FOUND', 'License key was not found.');
  }

  const usability = await evaluateLicenseUsability(ctx.env, license);
  if (!usability.usable) {
    throw new ApiException(403, usability.errorCode ?? 'LIC_REVOKED', usability.reason ?? 'License unavailable.');
  }

  if (license.user_id !== null) {
    throw new ApiException(409, 'AUTH_FORBIDDEN', 'This license key has already been claimed.');
  }

  const secret = requireSecret(ctx.env.LICENSE_HMAC_SECRET, 'LICENSE_HMAC_SECRET', ctx.env);
  const keyHash = await hmacSha256Hex(secret, normalizeLicenseKey(body.licenseKey));
  const nowIso = new Date().toISOString();

  const updateRes = await ctx.env.DB.prepare(
    `UPDATE licenses
     SET user_id = ?,
         status = CASE WHEN status = 'pending' THEN 'active' ELSE status END,
         updated_at = ?
     WHERE license_key_hash = ?
       AND user_id IS NULL
       AND status IN ('pending', 'active')
       AND (expires_at IS NULL OR expires_at > ?)`,
  )
    .bind(auth.user.id, nowIso, keyHash, nowIso)
    .run();

  if ((updateRes.meta?.changes ?? 0) === 0) {
    throw new ApiException(409, 'LIC_NOT_FOUND', 'Unable to claim this license key.');
  }

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: auth.user.role,
    action: 'license.claim',
    targetType: 'license',
    targetId: license.id,
    metadata: { maskedKey: license.license_key_masked },
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk(
    {
      license: {
        id: license.id,
        licenseKeyMasked: license.license_key_masked,
        userId: auth.user.id,
        planId: license.plan_id,
        planName: license.plan_name,
        status: 'active',
        maxDevices: license.max_devices,
        activeDevicesCount: 0,
        issuedAt: license.issued_at,
        expiresAt: license.expires_at,
      },
    },
    ctx.data.requestId,
  );
};
