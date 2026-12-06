export const SESSION_COOKIE_NAME = 'jiass_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function parseCookieHeader(header: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function buildSessionCookie(rawToken: string, request: Request, maxAgeSeconds = SESSION_TTL_SECONDS): string {
  const url = new URL(request.url);
  const isHttps = url.protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearSessionCookie(request: Request): string {
  return buildSessionCookie('', request, 0);
}
