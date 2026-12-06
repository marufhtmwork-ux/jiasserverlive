import type { Env } from './types';
import { ApiException } from './http';

const PBKDF2_ITERATIONS = 210_000;
const PBKDF2_HASH = 'SHA-512';
const PASSWORD_ALGORITHM_ID = 'PBKDF2-HMAC-SHA512-210K';
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 !== 0) return new Uint8Array(new ArrayBuffer(0));
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < hex.length; i += 2) {
    out[i / 2] = Number.parseInt(hex.slice(i, i + 2), 16);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function constantTimeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  return constantTimeEqual(enc.encode(a), enc.encode(b));
}

export function randomTokenHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

export function requireSecret(value: string | undefined, secretName: string, env: Env): string {
  if (value && value.length >= 16) return value;
  if (env.ENVIRONMENT === 'local' || env.ENVIRONMENT === 'test') {
    throw new ApiException(
      500,
      'INTERNAL_ERROR',
      `Missing ${secretName}. Configure .dev.vars from .dev.vars.example for local development.`,
    );
  }
  throw new ApiException(500, 'INTERNAL_ERROR', `Server configuration missing secret ${secretName}.`);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return toHex(new Uint8Array(sig));
}

/**
 * Combines HMAC-SHA256 server peppering with native Web Crypto PBKDF2-HMAC-SHA512
 * at 210,000 iterations, matching current OWASP Password Storage Cheat Sheet guidance.
 */
export async function hashPassword(
  password: string,
  pepper: string,
  providedSaltHex?: string,
): Promise<{ hashHex: string; saltHex: string; algorithm: string }> {
  const saltBytes = providedSaltHex
    ? fromHex(providedSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const pepperedHex = await hmacSha256Hex(pepper, password);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pepperedHex),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: PBKDF2_HASH,
    },
    baseKey,
    256,
  );
  return {
    hashHex: toHex(new Uint8Array(derived)),
    saltHex: toHex(saltBytes),
    algorithm: PASSWORD_ALGORITHM_ID,
  };
}

export async function verifyPassword(
  password: string,
  pepper: string,
  storedHashHex: string,
  storedSaltHex: string,
): Promise<boolean> {
  const candidate = await hashPassword(password, pepper, storedSaltHex);
  return constantTimeEqual(fromHex(candidate.hashHex), fromHex(storedHashHex));
}

export function generateFormattedLicenseKey(): { plaintextKey: string; maskedKey: string } {
  const groups: string[] = [];
  for (let g = 0; g < 3; g += 1) {
    const rnd = new Uint8Array(4);
    crypto.getRandomValues(rnd);
    let segment = '';
    for (let i = 0; i < 4; i += 1) {
      segment += KEY_ALPHABET[(rnd[i] ?? 0) % KEY_ALPHABET.length];
    }
    groups.push(segment);
  }
  const plaintextKey = `JIASS-${groups[0]}-${groups[1]}-${groups[2]}`;
  const maskedKey = `JIASS-••••-••••-${groups[2]}`;
  return { plaintextKey, maskedKey };
}

export function normalizeLicenseKey(raw: string): string {
  return raw.trim().toUpperCase();
}

export function maskLicenseKey(normalized: string): string {
  const parts = normalized.split('-');
  const last = parts[parts.length - 1] ?? 'XXXX';
  return `JIASS-••••-••••-${last}`;
}

export async function signLicenseLeaseJwt(
  payload: Record<string, unknown>,
  pkcs8PrivateKeyB64: string | undefined,
): Promise<string | null> {
  if (!pkcs8PrivateKeyB64) return null;
  try {
    const pkcs8 = fromBase64(pkcs8PrivateKeyB64);
    const key = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
    const enc = new TextEncoder();
    const headerPart = toBase64Url(enc.encode(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })));
    const payloadPart = toBase64Url(enc.encode(JSON.stringify(payload)));
    const signingInput = `${headerPart}.${payloadPart}`;
    const sig = await crypto.subtle.sign('Ed25519', key, enc.encode(signingInput));
    return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
  } catch {
    return null;
  }
}
