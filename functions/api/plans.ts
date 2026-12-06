import type { PlanDto } from '../../packages/contracts/src/cloud';
import { jsonOk } from '../_lib/http';
import type { AppPagesContext } from '../_lib/types';

interface PlanRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_cents: number;
  price_yearly_cents: number;
  currency: string;
  billing_interval: 'monthly' | 'yearly' | 'lifetime';
  default_max_devices: number;
  features_json: string;
  is_active: number;
}

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const result = await ctx.env.DB.prepare(
    `SELECT id, slug, name, description, price_cents, price_yearly_cents, currency,
            billing_interval, default_max_devices, features_json, is_active
     FROM plans
     WHERE is_active = 1
     ORDER BY price_cents ASC`,
  ).all<PlanRow>();

  const plans: PlanDto[] = (result.results ?? []).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    priceMonthlyCents: row.price_cents,
    priceYearlyCents: row.price_yearly_cents,
    currency: row.currency,
    billingInterval: row.billing_interval,
    defaultMaxDevices: row.default_max_devices,
    highlighted: row.slug === 'pro',
    features: JSON.parse(row.features_json || '[]') as string[],
    isActive: row.is_active === 1,
  }));

  return jsonOk(
    {
      plans,
      freeAccessMode: ctx.env.FREE_ACCESS_MODE === 'true',
    },
    ctx.data.requestId,
  );
};
