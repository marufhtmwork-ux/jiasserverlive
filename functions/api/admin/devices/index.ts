import type { CloudDeviceDto } from '../../../../packages/contracts/src/cloud';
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
    SELECT d.id, d.user_id, u.email AS customer_email, d.license_id, l.license_key_masked,
           d.machine_name, d.os_version, d.agent_version, d.cpu_model, d.ram_total_mb,
           d.gpu_model, d.last_local_ip, d.status, d.first_activated_at, d.last_seen_at
    FROM devices d
    INNER JOIN users u ON u.id = d.user_id
    INNER JOIN licenses l ON l.id = d.license_id
    WHERE 1=1`;
  const binds: unknown[] = [];

  if (['active', 'deactivated', 'revoked'].includes(status)) {
    sql += ' AND d.status = ?';
    binds.push(status);
  }
  if (query) {
    sql += ' AND (d.machine_name LIKE ? OR u.email LIKE ? OR d.last_local_ip LIKE ?)';
    binds.push(`%${query}%`, `%${query}%`, `%${query}%`);
  }
  sql += ' ORDER BY d.last_seen_at DESC LIMIT 200';

  const res = await ctx.env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  const devices: CloudDeviceDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    customerEmail: String(r.customer_email),
    licenseId: String(r.license_id),
    licenseKeyMasked: String(r.license_key_masked),
    machineName: String(r.machine_name),
    osVersion: String(r.os_version),
    agentVersion: String(r.agent_version),
    cpuModel: r.cpu_model ? String(r.cpu_model) : 'Unknown CPU',
    ramTotalMb: Number(r.ram_total_mb ?? 0),
    gpuModel: r.gpu_model ? String(r.gpu_model) : 'Unknown GPU',
    lastLocalIp: r.last_local_ip ? String(r.last_local_ip) : '—',
    status: r.status as CloudDeviceDto['status'],
    firstActivatedAt: String(r.first_activated_at),
    lastSeenAt: String(r.last_seen_at),
  }));

  return jsonOk({ devices }, ctx.data.requestId);
};
