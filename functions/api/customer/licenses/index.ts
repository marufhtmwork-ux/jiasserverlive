import type { LicenseDto } from '../../../../packages/contracts/src/cloud';
import { requireAuth } from '../../../_lib/auth';
import { jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: false });

  const res = await ctx.env.DB.prepare(
    `SELECT l.id, l.license_key_masked, l.user_id, l.plan_id, p.name AS plan_name,
            l.status, l.max_devices, l.issued_at, l.expires_at, l.revoked_at, l.revoke_reason,
            (SELECT COUNT(*) FROM devices d WHERE d.license_id = l.id AND d.status = 'active') AS active_devices_count
     FROM licenses l
     INNER JOIN plans p ON p.id = l.plan_id
     WHERE l.user_id = ?
     ORDER BY l.issued_at DESC`,
  )
    .bind(auth.user.id)
    .all<Record<string, unknown>>();

  const licenses: LicenseDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    licenseKeyMasked: String(r.license_key_masked),
    userId: r.user_id ? String(r.user_id) : null,
    planId: String(r.plan_id),
    planName: String(r.plan_name),
    status: r.status as LicenseDto['status'],
    maxDevices: Number(r.max_devices),
    activeDevicesCount: Number(r.active_devices_count ?? 0),
    issuedAt: String(r.issued_at),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    revokedAt: r.revoked_at ? String(r.revoked_at) : null,
    revokeReason: r.revoke_reason ? String(r.revoke_reason) : null,
  }));

  return jsonOk({ licenses }, ctx.data.requestId);
};
