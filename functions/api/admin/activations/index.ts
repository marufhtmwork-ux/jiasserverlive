import { requireAdmin } from '../../../_lib/auth';
import { jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const res = await ctx.env.DB.prepare(
    `SELECT a.id, a.license_id, l.license_key_masked, a.device_id, d.machine_name,
            a.user_id, u.email AS customer_email, a.event_type, a.agent_version,
            a.ip_address, a.outcome, a.reason, a.created_at
     FROM activations a
     INNER JOIN licenses l ON l.id = a.license_id
     LEFT JOIN devices d ON d.id = a.device_id
     LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.created_at DESC LIMIT 200`,
  ).all<Record<string, unknown>>();

  return jsonOk({ activations: res.results ?? [] }, ctx.data.requestId);
};
