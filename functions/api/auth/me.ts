import { requireAuth } from '../../_lib/auth';
import { jsonOk } from '../../_lib/http';
import type { AppPagesContext } from '../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, { requireCsrf: false });
  return jsonOk(
    {
      user: auth.user,
      csrfToken: auth.csrfSecret,
      expiresAt: auth.expiresAt,
    },
    ctx.data.requestId,
  );
};
