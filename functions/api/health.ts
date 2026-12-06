import { jsonOk } from '../_lib/http';
import type { AppPagesContext } from '../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const row = await ctx.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
  return jsonOk(
    {
      status: row?.ok === 1 ? 'healthy' : 'degraded',
      database: 'cloudflare-d1',
      environment: ctx.env.ENVIRONMENT ?? 'unknown',
    },
    ctx.data.requestId,
  );
};
