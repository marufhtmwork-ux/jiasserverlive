import { z } from 'zod';
import { writeAuditLog } from '../../../_lib/audit';
import { requireAdmin } from '../../../_lib/auth';
import { ApiException, getClientIp, jsonOk, parseJsonBody } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';
import { validateWith } from '../../../_lib/validation';

const patchPlanSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(300).optional(),
  priceCents: z.number().int().min(0).max(10_000_000).optional(),
  priceYearlyCents: z.number().int().min(0).max(100_000_000).optional(),
  defaultMaxDevices: z.number().int().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
});

export const onRequestPatch: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAdmin(ctx.request, ctx.env);
  const planId = String(ctx.params.id ?? '');
  const body = validateWith(patchPlanSchema, await parseJsonBody(ctx.request));

  const existing = await ctx.env.DB.prepare('SELECT id FROM plans WHERE id = ? LIMIT 1')
    .bind(planId)
    .first<{ id: string }>();
  if (!existing) {
    throw new ApiException(404, 'VALIDATION_ERROR', 'Plan not found.');
  }

  const nowIso = new Date().toISOString();
  await ctx.env.DB.prepare(
    `UPDATE plans
     SET name = COALESCE(?, name),
         description = COALESCE(?, description),
         price_cents = COALESCE(?, price_cents),
         price_yearly_cents = COALESCE(?, price_yearly_cents),
         default_max_devices = COALESCE(?, default_max_devices),
         is_active = COALESCE(?, is_active),
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      body.name ?? null,
      body.description ?? null,
      body.priceCents ?? null,
      body.priceYearlyCents ?? null,
      body.defaultMaxDevices ?? null,
      body.isActive === undefined ? null : body.isActive ? 1 : 0,
      nowIso,
      planId,
    )
    .run();

  await writeAuditLog(ctx.env, {
    actorUserId: auth.user.id,
    actorType: 'admin',
    action: 'admin.plan_update',
    targetType: 'plan',
    targetId: planId,
    ipAddress: getClientIp(ctx.request),
  });

  return jsonOk({ id: planId, updated: true }, ctx.data.requestId);
};
