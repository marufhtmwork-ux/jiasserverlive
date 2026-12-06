import type { PlanDto } from '../../../../packages/contracts/src/cloud';
import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { adminUpsertPlanSchema, validateWith } from '../../../_lib/validation';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const res = await ctx.env.DB.prepare(
    `SELECT id, slug, name, description, price_cents, price_yearly_cents, currency,
            billing_interval, default_max_devices, features_json, is_active
     FROM plans ORDER BY price_cents ASC`,
  ).all<Record<string, unknown>>();

  const plans: PlanDto[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    description: String(r.description),
    priceMonthlyCents: Number(r.price_cents),
    priceYearlyCents: Number(r.price_yearly_cents),
    currency: String(r.currency),
    billingInterval: r.billing_interval as PlanDto['billingInterval'],
    defaultMaxDevices: Number(r.default_max_devices),
    highlighted: String(r.slug) === 'pro',
    features: JSON.parse(String(r.features_json ?? '[]')) as string[],
    isActive: Number(r.is_active) === 1,
  }));

  return jsonOk({ plans }, ctx.data.requestId);
};

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const body = validateWith(adminUpsertPlanSchema, await parseJsonBody(ctx.request));

  const existing = await ctx.env.DB.prepare('SELECT id FROM plans WHERE slug = ? LIMIT 1')
    .bind(body.slug)
    .first<{ id: string }>();
  if (existing) {
    throw new ApiException(409, 'VALIDATION_ERROR', 'A plan with that slug already exists.');
  }

  const planId = `plan_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await ctx.env.DB.prepare(
    `INSERT INTO plans (
       id, slug, name, description, price_cents, price_yearly_cents, currency,
       billing_interval, duration_days, default_max_devices, features_json, is_active,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      planId,
      body.slug,
      body.name,
      body.description,
      body.priceCents,
      body.priceYearlyCents,
      body.currency,
      body.billingInterval,
      body.durationDays ?? 30,
      body.defaultMaxDevices,
      JSON.stringify(body.features),
      body.isActive ? 1 : 0,
      nowIso,
      nowIso,
    )
    .run();

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.plan_create',
    targetType: 'plan',
    targetId: planId,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ id: planId }, ctx.data.requestId, 201);
};
