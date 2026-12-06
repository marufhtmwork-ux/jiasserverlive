import { getClientIp, jsonOk, parseJsonBody } from '../../_lib/http';
import { activateAndBindDevice } from '../../_lib/license-service';
import { enforceRateLimit } from '../../_lib/rate-limit';
import type { AppPagesContext } from '../../_lib/types';
import { activateLicenseSchema, validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const ip = getClientIp(ctx.request);

  await enforceRateLimit(ctx.env, {
    bucketPrefix: 'agent:activate',
    identifier: ip,
    maxAttempts: 12,
    windowSeconds: 900,
    blockSeconds: 900,
  });

  const body = validateWith(activateLicenseSchema, await parseJsonBody(ctx.request));
  const result = await activateAndBindDevice(ctx.env, {
    ...body,
    clientIp: ip,
  });

  return jsonOk(result, ctx.data.requestId);
};
