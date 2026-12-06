import { ApiException, getClientIp, jsonOk } from '../../_lib/http';
import {
  paymentWebhookPayloadSchema,
  processVerifiedPaymentWebhook,
  verifyPaymentWebhookSignature,
} from '../../_lib/payment-service';
import type { AppPagesContext } from '../../_lib/types';
import { validateWith } from '../../_lib/validation';

export const onRequestPost: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  const rawBody = await ctx.request.text();
  const signatureHeader =
    ctx.request.headers.get('X-Payment-Signature') ?? ctx.request.headers.get('X-Signature-256');

  await verifyPaymentWebhookSignature(ctx.env, rawBody, signatureHeader);

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawBody);
  } catch {
    throw new ApiException(400, 'VALIDATION_ERROR', 'Malformed JSON webhook payload.');
  }

  const payload = validateWith(paymentWebhookPayloadSchema, parsedRaw);
  const result = await processVerifiedPaymentWebhook(ctx.env, payload, getClientIp(ctx.request));

  return jsonOk(result, ctx.data.requestId, result.deduplicated ? 200 : 201);
};
