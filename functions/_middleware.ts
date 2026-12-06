import { ApiException, jsonError } from './_lib/http';
import type { Env, RequestContextData } from './_lib/types';

export const onRequest: PagesFunction<Env, string, RequestContextData> = async (context) => {
  const requestId = `req_${crypto.randomUUID()}`;
  context.data.requestId = requestId;

  const url = new URL(context.request.url);
  if (!url.pathname.startsWith('/api/')) {
    return context.next();
  }

  try {
    const response = await context.next();
    const headers = new Headers(response.headers);
    headers.set('X-Request-Id', requestId);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (err) {
    if (err instanceof ApiException) {
      return jsonError(err.status, err.code, err.message, requestId, err.details);
    }
    console.error(`[API ERROR] requestId=${requestId}`, err);
    return jsonError(500, 'INTERNAL_ERROR', 'An unexpected server error occurred.', requestId);
  }
};
