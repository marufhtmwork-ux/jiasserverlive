import { requireAuth } from '../../_lib/auth';
import { getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { activateAndBindDevice } from '../../_lib/license-service';
import type { AppPagesContext } from '../../_lib/types';
import { activateLicenseSchema, validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const auth = await requireAuth(ctx.request, ctx.env, {
    requireCsrf: true,
    requireVerifiedEmail: true,
  });
  const body = validateWith(activateLicenseSchema, await parseJsonBody(ctx.request));

  const result = await activateAndBindDevice(ctx.env, {
    ...body,
    clientIp: getClientIp(ctx.request),
    actingUserId: auth.user.id,
  });

  return jsonOk(result, ctx.data.requestId);
};
