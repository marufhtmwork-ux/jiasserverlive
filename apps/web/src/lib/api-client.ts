import type { ApiEnvelope, ApiErrorCode } from '@jiass/contracts';

export class ApiClientError extends Error {
  public readonly code: ApiErrorCode;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ApiErrorCode,
    message: string,
    status: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let inMemoryCsrfToken: string | null = null;

export function setClientCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getClientCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');

  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (method !== 'GET' && inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let envelope: ApiEnvelope<T> | null = null;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiClientError(
      'INTERNAL_ERROR',
      `Unexpected non-JSON response (HTTP ${response.status}). Ensure Cloudflare Pages Functions are running.`,
      response.status,
    );
  }

  if (!response.ok || !envelope.ok || envelope.data === null) {
    const err = envelope.error;
    throw new ApiClientError(
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? `Request failed with HTTP ${response.status}.`,
      response.status,
      err?.details,
    );
  }

  return envelope.data;
}
