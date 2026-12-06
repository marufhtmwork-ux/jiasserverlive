import type { AuditLogDto } from '../../../../packages/contracts/src/cloud';
import { requireAdmin } from '../../../_lib/auth';
import { jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const url = new URL(ctx.request.url);
  const query = (url.searchParams.get('q') ?? '').trim();
  const actorType = url.searchParams.get('actorType') ?? 'all';

  let sql = `
    SELECT a.id, COALESCE(u.email, 'system') AS actor_email, a.actor_type,
           a.action, a.target_type, a.target_id, a.ip_address, a.metadata_json, a.created_at
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_user_id
    WHERE 1=1`;
  const binds: unknown[] = [];

  if (['customer', 'admin', 'agent', 'system'].includes(actorType)) {
    sql += ' AND a.actor_type = ?';
    binds.push(actorType);
  }
  if (query) {
    sql += ' AND (a.action LIKE ? OR u.email LIKE ? OR a.metadata_json LIKE ?)';
    binds.push(`%${query}%`, `%${query}%`, `%${query}%`);
  }
  sql += ' ORDER BY a.created_at DESC LIMIT 250';

  const res = await ctx.env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  const auditLogs: AuditLogDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    actorEmail: String(r.actor_email),
    actorType: r.actor_type as AuditLogDto['actorType'],
    action: String(r.action),
    targetType: String(r.target_type),
    targetId: String(r.target_id),
    ipAddress: r.ip_address ? String(r.ip_address) : '—',
    metadataSummary: String(r.metadata_json ?? '{}'),
    createdAt: String(r.created_at),
  }));

  return jsonOk({ auditLogs }, ctx.data.requestId);
};
