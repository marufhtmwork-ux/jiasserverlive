import type { LicenseDto } from '../../../../packages/contracts/src/cloud';
import { requireAdmin } from '../../../_lib/auth';
import { jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const url = new URL(ctx.request.url);
  const query = (url.searchParams.get('q') ?? '').trim();
  const status = url.searchParams.get('status') ?? 'all';

  let sql = `
    SELECT l.id, l.license_key_masked, l.user_id, u.email AS customer_email,
           l.plan_id, p.name AS plan_name, l.status, l.max_devices,
           l.issued_at, l.expires_at, l.revoked_at, l.revoke_reason,
           (SELECT COUNT(*) FROM devices d WHERE d.license_id = l.id AND d.status = 'active') AS active_devices_count
    FROM licenses l
    INNER JOIN plans p ON p.id = l.plan_id
    LEFT JOIN users u ON u.id = l.user_id
    WHERE 1=1`;
  const binds: unknown[] = [];

  if (['pending', 'active', 'suspended', 'revoked', 'expired'].includes(status)) {
    sql += ' AND l.status = ?';
    binds.push(status);
  }
  if (query) {
    sql += ' AND (l.license_key_masked LIKE ? OR u.email LIKE ? OR p.name LIKE ?)';
    binds.push(`%${query}%`, `%${query}%`, `%${query}%`);
  }
  sql += ' ORDER BY l.created_at DESC LIMIT 200';

  const res = await ctx.env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  const licenses: LicenseDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    licenseKeyMasked: String(r.license_key_masked),
    userId: r.user_id ? String(r.user_id) : null,
    customerEmail: r.customer_email ? String(r.customer_email) : undefined,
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
