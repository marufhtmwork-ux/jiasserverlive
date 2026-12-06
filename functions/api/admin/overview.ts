import { requireAdmin } from '../../_lib/auth';
import { jsonOk } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const [usersRow, activeUsersRow, licTotalRow, licActiveRow, devActiveRow, devTotalRow, payRow, tktRow, logsRes] =
    await Promise.all([
      ctx.env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first<{ cnt: number }>(),
      ctx.env.DB.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE account_status = 'active'`).first<{ cnt: number }>(),
      ctx.env.DB.prepare('SELECT COUNT(*) AS cnt FROM licenses').first<{ cnt: number }>(),
      ctx.env.DB.prepare(`SELECT COUNT(*) AS cnt FROM licenses WHERE status = 'active'`).first<{ cnt: number }>(),
      ctx.env.DB.prepare(`SELECT COUNT(*) AS cnt FROM devices WHERE status = 'active'`).first<{ cnt: number }>(),
      ctx.env.DB.prepare('SELECT COUNT(*) AS cnt FROM devices').first<{ cnt: number }>(),
      ctx.env.DB.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE status = 'succeeded'`).first<{ total: number }>(),
      ctx.env.DB.prepare(`SELECT COUNT(*) AS cnt FROM support_tickets WHERE status IN ('open','in_progress')`).first<{ cnt: number }>(),
      ctx.env.DB.prepare(
        `SELECT a.id, COALESCE(u.email, 'system') AS actor_email, a.actor_type,
                a.action, a.target_type, a.target_id, a.ip_address, a.metadata_json, a.created_at
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.created_at DESC LIMIT 8`,
      ).all<Record<string, unknown>>(),
    ]);

  return jsonOk(
    {
      stats: {
        totalUsers: Number(usersRow?.cnt ?? 0),
        activeUsers: Number(activeUsersRow?.cnt ?? 0),
        totalLicenses: Number(licTotalRow?.cnt ?? 0),
        activeLicenses: Number(licActiveRow?.cnt ?? 0),
        activeDevices: Number(devActiveRow?.cnt ?? 0),
        totalDevices: Number(devTotalRow?.cnt ?? 0),
        revenueCents: Number(payRow?.total ?? 0),
        openTickets: Number(tktRow?.cnt ?? 0),
      },
      recentAuditLogs: (logsRes.results ?? []).map((r) => ({
        id: String(r.id),
        actorEmail: String(r.actor_email),
        actorType: r.actor_type,
        action: String(r.action),
        targetType: String(r.target_type),
        targetId: String(r.target_id),
        ipAddress: r.ip_address ? String(r.ip_address) : '—',
        metadataSummary: String(r.metadata_json ?? '{}'),
        createdAt: String(r.created_at),
      })),
    },
    ctx.data.requestId,
  );
};
