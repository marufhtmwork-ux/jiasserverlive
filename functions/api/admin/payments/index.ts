import type { PaymentRecordDto } from '../../../../packages/contracts/src/cloud';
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
    SELECT pay.id, pay.user_id, u.email AS customer_email, p.name AS plan_name,
           pay.provider, pay.external_event_id, pay.amount_cents, pay.currency,
           pay.status, pay.created_at
    FROM payments pay
    INNER JOIN users u ON u.id = pay.user_id
    INNER JOIN plans p ON p.id = pay.plan_id
    WHERE 1=1`;
  const binds: unknown[] = [];

  if (['pending', 'succeeded', 'failed', 'refunded'].includes(status)) {
    sql += ' AND pay.status = ?';
    binds.push(status);
  }
  if (query) {
    sql += ' AND (u.email LIKE ? OR pay.external_event_id LIKE ?)';
    binds.push(`%${query}%`, `%${query}%`);
  }
  sql += ' ORDER BY pay.created_at DESC LIMIT 200';

  const res = await ctx.env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  const payments: PaymentRecordDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    customerEmail: String(r.customer_email),
    planName: String(r.plan_name),
    provider: String(r.provider),
    externalEventId: String(r.external_event_id),
    amountCents: Number(r.amount_cents),
    currency: String(r.currency),
    status: r.status as PaymentRecordDto['status'],
    createdAt: String(r.created_at),
  }));

  return jsonOk({ payments }, ctx.data.requestId);
};
