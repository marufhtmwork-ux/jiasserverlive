import { sha256Hex } from '../../_lib/crypto';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { evaluateLicenseUsability, findLicenseByKey } from '../../_lib/license-service';
import { enforceRateLimit } from '../../_lib/rate-limit';
import type { AppPagesContext } from '../../_lib/types';
import { validateLicenseSchema, validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const ip = getClientIp(ctx.request);

  await enforceRateLimit(ctx.env, {
    bucketPrefix: 'lic:validate',
    identifier: ip,
    maxAttempts: 20,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const body = validateWith(validateLicenseSchema, await parseJsonBody(ctx.request));
  const license = await findLicenseByKey(ctx.env, body.licenseKey);

  if (!license) {
    throw new ApiException(404, 'LIC_NOT_FOUND', 'License key not found.');
  }

  const usability = await evaluateLicenseUsability(ctx.env, license);
  const countRow = await ctx.env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM devices WHERE license_id = ? AND status = 'active'`,
  )
    .bind(license.id)
    .first<{ cnt: number }>();

  let isFingerprintBound = false;
  if (body.fingerprintHash) {
    const fpHash = await sha256Hex(body.fingerprintHash.toLowerCase());
    const bound = await ctx.env.DB.prepare(
      `SELECT id FROM devices WHERE license_id = ? AND device_fingerprint_hash = ? AND status = 'active' LIMIT 1`,
    )
      .bind(license.id, fpHash)
      .first<{ id: string }>();
    isFingerprintBound = Boolean(bound);
  }

  return jsonOk(
    {
      valid: usability.usable,
      status: usability.effectiveStatus,
      reason: usability.reason ?? null,
      license: {
        id: license.id,
        maskedKey: license.license_key_masked,
        planName: license.plan_name,
        maxDevices: license.max_devices,
        activeDevicesCount: Number(countRow?.cnt ?? 0),
        expiresAt: license.expires_at,
        isAssigned: license.user_id !== null,
      },
      isFingerprintBound,
    },
    ctx.data.requestId,
  );
};
