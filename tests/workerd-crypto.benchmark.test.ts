import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('Cloudflare workerd Web Crypto PBKDF2 OWASP Benchmark', () => {
  let mf: Miniflare;

  beforeAll(() => {
    mf = new Miniflare({
      modules: true,
      script: `
        export default {
          async fetch(request) {
            const url = new URL(request.url);
            const hash = url.searchParams.get('hash') || 'SHA-512';
            const iterations = Number(url.searchParams.get('iterations') || '210000');
            const enc = new TextEncoder();
            const start = Date.now();
            try {
              const hmacKey = await crypto.subtle.importKey(
                'raw',
                enc.encode('benchmark-pepper-32-bytes-secret-key'),
                { name: 'HMAC', hash: 'SHA-256' },
                false,
                ['sign']
              );
              const peppered = await crypto.subtle.sign('HMAC', hmacKey, enc.encode('StrongBenchPass!2026'));
              const baseKey = await crypto.subtle.importKey(
                'raw',
                peppered,
                { name: 'PBKDF2' },
                false,
                ['deriveBits']
              );
              const salt = crypto.getRandomValues(new Uint8Array(16));
              const bits = await crypto.subtle.deriveBits(
                { name: 'PBKDF2', salt, iterations, hash },
                baseKey,
                256
              );
              return Response.json({
                ok: true,
                hash,
                iterations,
                durationMs: Date.now() - start,
                derivedBytes: bits.byteLength
              });
            } catch (err) {
              return Response.json({
                ok: false,
                hash,
                iterations,
                errorName: err?.name || 'Error',
                message: String(err?.message || err)
              }, { status: 400 });
            }
          }
        };
      `,
    });
  });

  afterAll(async () => {
    await mf.dispose();
  });

  it('benchmarks OWASP PBKDF2-HMAC-SHA512 at 210,000 iterations + pepper inside workerd', async () => {
    const runs: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const resp = await mf.dispatchFetch('https://bench.local/?hash=SHA-512&iterations=210000');
      const data = (await resp.json()) as {
        ok: boolean;
        iterations: number;
        durationMs: number;
        derivedBytes: number;
      };
      expect(resp.status).toBe(200);
      expect(data.ok).toBe(true);
      expect(data.derivedBytes).toBe(32);
      runs.push(data.durationMs);
    }
    const maxMs = Math.max(...runs);
    console.info(`[workerd PBKDF2-SHA512 210k Benchmark] runs(ms)=${runs.join(', ')} max=${maxMs}ms`);
    expect(maxMs).toBeLessThan(2000);
  });

  it('benchmarks OWASP PBKDF2-HMAC-SHA256 at 600,000 iterations inside workerd for comparison', async () => {
    const resp = await mf.dispatchFetch('https://bench.local/?hash=SHA-256&iterations=600000');
    const data = (await resp.json()) as { ok: boolean; durationMs: number; derivedBytes: number };
    expect(resp.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.derivedBytes).toBe(32);
    console.info(`[workerd PBKDF2-SHA256 600k Benchmark] duration=${data.durationMs}ms`);
  });
});
