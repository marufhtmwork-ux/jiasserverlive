import type { ApiEnvelope, ApiErrorCode } from '../../packages/contracts/src/common';

export class ApiException extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function jsonOk<T>(
  data: T,
  requestId: string,
  status = 200,
  extraHeaders?: HeadersInit,
): Response {
  const payload: ApiEnvelope<T> = {
    ok: true,
    data,
    error: null,
    requestId,
    timestamp: new Date().toISOString(),
  };
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(JSON.stringify(payload), { status, headers });
}

export function jsonError(
  status: number,
  code: ApiErrorCode,
  message: string,
  requestId: string,
  details?: Record<string, unknown>,
  extraHeaders?: HeadersInit,
): Response {
  const payload: ApiEnvelope<null> = {
    ok: false,
    data: null,
    error: { code, message, details },
    requestId,
    timestamp: new Date().toISOString(),
  };
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(JSON.stringify(payload), { status, headers });
}

export async function parseJsonBody<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ApiException(400, 'VALIDATION_ERROR', 'Request body must be valid JSON.');
  }
}

export function getClientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    '127.0.0.1'
  );
}
