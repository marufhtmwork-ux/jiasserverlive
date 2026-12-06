import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { adminUpdateLicenseSchema, validateWith } from '../../../_lib/validation';

export const onRequestPatch: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const licenseId = String(ctx.params.id ?? '');
  const body = validateWith(adminUpdateLicenseSchema, await parseJsonBody(ctx.request));

  const existing = await ctx.env.DB.prepare('SELECT id, status FROM licenses WHERE id = ? LIMIT 1')
    .bind(licenseId)
    .first<{ id: string; status: string }>();
  if (!existing) {
    throw new ApiException(404, 'LIC_NOT_FOUND', 'License not found.');
  }

  const nowIso = new Date().toISOString();
  const revokedAt = body.status === 'revoked' ? nowIso : body.status === 'active' ? null : undefined;

  await ctx.env.DB.prepare(
    `UPDATE licenses
     SET status = COALESCE(?, status),
         max_devices = COALESCE(?, max_devices),
         expires_at = CASE WHEN ? = 1 THEN ? ELSE expires_at END,
         revoked_at = CASE WHEN ? = 1 THEN ? ELSE revoked_at END,
         revoke_reason = COALESCE(?, revoke_reason),
         notes = COALESCE(?, notes),
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      body.status ?? null,
      body.maxDevices ?? null,
      body.expiresAt !== undefined ? 1 : 0,
      body.expiresAt ?? null,
      revokedAt !== undefined ? 1 : 0,
      revokedAt ?? null,
      body.revokeReason ?? null,
      body.notes ?? null,
      nowIso,
      licenseId,
    )
    .run();

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.license_update',
    targetType: 'license',
    targetId: licenseId,
    metadata: body as Record<string, unknown>,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ id: licenseId, updated: true }, ctx.data.requestId);
};
