import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Miniflare } from 'miniflare';

import { onRequest as apiMiddleware } from '../../functions/_middleware';
import type { Env } from '../../functions/_lib/types';
import { setTestEmailSink, type DevOutboxMessage } from '../../functions/_lib/email';
import { hashPassword } from '../../functions/_lib/crypto';

import * as healthFn from '../../functions/api/health';
import * as plansFn from '../../functions/api/plans';
import * as registerFn from '../../functions/api/auth/register';
import * as loginFn from '../../functions/api/auth/login';
import * as logoutFn from '../../functions/api/auth/logout';
import * as meFn from '../../functions/api/auth/me';
import * as verifyEmailFn from '../../functions/api/auth/verify-email';
import * as resendVerifyFn from '../../functions/api/auth/resend-verification';
import * as forgotFn from '../../functions/api/auth/forgot-password';
import * as resetFn from '../../functions/api/auth/reset-password';

import * as custOverviewFn from '../../functions/api/customer/overview';
import * as custProfileFn from '../../functions/api/customer/profile';
import * as custPasswordFn from '../../functions/api/customer/password';
import * as custSessionsFn from '../../functions/api/customer/sessions/index';
import * as custSessionByIdFn from '../../functions/api/customer/sessions/[id]';
import * as custLicensesFn from '../../functions/api/customer/licenses/index';
import * as custClaimFn from '../../functions/api/customer/licenses/claim';
import * as custClaimFreeFn from '../../functions/api/customer/licenses/claim-free';
import * as custDevicesFn from '../../functions/api/customer/devices/index';
import * as custDeviceRevokeFn from '../../functions/api/customer/devices/[id]/revoke';
import * as custReleasesFn from '../../functions/api/customer/releases';

import * as licValidateFn from '../../functions/api/licenses/validate';
import * as licActivateFn from '../../functions/api/licenses/activate';
import * as agentActivateFn from '../../functions/api/agent/activate';
import * as agentHeartbeatFn from '../../functions/api/agent/heartbeat';
import * as agentDeactivateFn from '../../functions/api/agent/deactivate';
import * as releasesLatestFn from '../../functions/api/releases/latest';

import * as adminOverviewFn from '../../functions/api/admin/overview';
import * as adminUsersFn from '../../functions/api/admin/users/index';
import * as adminUserByIdFn from '../../functions/api/admin/users/[id]';
import * as adminPlansFn from '../../functions/api/admin/plans/index';
import * as adminPlanByIdFn from '../../functions/api/admin/plans/[id]';
import * as adminLicensesFn from '../../functions/api/admin/licenses/index';
import * as adminGenLicensesFn from '../../functions/api/admin/licenses/generate';
import * as adminLicenseByIdFn from '../../functions/api/admin/licenses/[id]';
import * as adminDevicesFn from '../../functions/api/admin/devices/index';
import * as adminDeviceRevokeFn from '../../functions/api/admin/devices/[id]/revoke';
import * as adminActivationsFn from '../../functions/api/admin/activations/index';
import * as adminReleasesFn from '../../functions/api/admin/releases/index';
import * as adminPaymentsFn from '../../functions/api/admin/payments/index';
import * as adminAuditFn from '../../functions/api/admin/audit-logs/index';
import * as adminSupportFn from '../../functions/api/admin/support/index';
import * as adminSupportByIdFn from '../../functions/api/admin/support/[id]';
import * as paymentWebhookFn from '../../functions/api/webhooks/payment';

type HandlerModule = Partial<Record<'onRequestGet' | 'onRequestPost' | 'onRequestPatch' | 'onRequestDelete', PagesFunction>>;

interface RouteEntry {
  pattern: RegExp;
  paramNames: string[];
  mod: HandlerModule;
}

function compileRoute(routePattern: string, mod: HandlerModule): RouteEntry {
  const paramNames: string[] = [];
  const regexStr = routePattern
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        paramNames.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { pattern: new RegExp(`^${regexStr}$`), paramNames, mod };
}

const ROUTES: RouteEntry[] = [
  compileRoute('/api/health', healthFn),
  compileRoute('/api/plans', plansFn),
  compileRoute('/api/auth/register', registerFn),
  compileRoute('/api/auth/login', loginFn),
  compileRoute('/api/auth/logout', logoutFn),
  compileRoute('/api/auth/me', meFn),
  compileRoute('/api/auth/verify-email', verifyEmailFn),
  compileRoute('/api/auth/resend-verification', resendVerifyFn),
  compileRoute('/api/auth/forgot-password', forgotFn),
  compileRoute('/api/auth/reset-password', resetFn),
  compileRoute('/api/customer/overview', custOverviewFn),
  compileRoute('/api/customer/profile', custProfileFn),
  compileRoute('/api/customer/password', custPasswordFn),
  compileRoute('/api/customer/sessions', custSessionsFn),
  compileRoute('/api/customer/sessions/:id', custSessionByIdFn),
  compileRoute('/api/customer/licenses', custLicensesFn),
  compileRoute('/api/customer/licenses/claim', custClaimFn),
  compileRoute('/api/customer/licenses/claim-free', custClaimFreeFn),
  compileRoute('/api/customer/devices', custDevicesFn),
  compileRoute('/api/customer/devices/:id/revoke', custDeviceRevokeFn),
  compileRoute('/api/customer/releases', custReleasesFn),
  compileRoute('/api/licenses/validate', licValidateFn),
  compileRoute('/api/licenses/activate', licActivateFn),
  compileRoute('/api/agent/activate', agentActivateFn),
  compileRoute('/api/agent/heartbeat', agentHeartbeatFn),
  compileRoute('/api/agent/deactivate', agentDeactivateFn),
  compileRoute('/api/releases/latest', releasesLatestFn),
  compileRoute('/api/admin/overview', adminOverviewFn),
  compileRoute('/api/admin/users', adminUsersFn),
  compileRoute('/api/admin/users/:id', adminUserByIdFn),
  compileRoute('/api/admin/plans', adminPlansFn),
  compileRoute('/api/admin/plans/:id', adminPlanByIdFn),
  compileRoute('/api/admin/licenses', adminLicensesFn),
  compileRoute('/api/admin/licenses/generate', adminGenLicensesFn),
  compileRoute('/api/admin/licenses/:id', adminLicenseByIdFn),
  compileRoute('/api/admin/devices', adminDevicesFn),
  compileRoute('/api/admin/devices/:id/revoke', adminDeviceRevokeFn),
  compileRoute('/api/admin/activations', adminActivationsFn),
  compileRoute('/api/admin/releases', adminReleasesFn),
  compileRoute('/api/admin/payments', adminPaymentsFn),
  compileRoute('/api/admin/audit-logs', adminAuditFn),
  compileRoute('/api/admin/support', adminSupportFn),
  compileRoute('/api/admin/support/:id', adminSupportByIdFn),
  compileRoute('/api/webhooks/payment', paymentWebhookFn),
];

function stripSqlComments(sql: string): string {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
}

export class TestPagesHarness {
  public mf!: Miniflare;
  public db!: D1Database;
  public env!: Env;
  public outbox: DevOutboxMessage[] = [];

  async init(): Promise<void> {
    this.mf = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'test-jiass-db' },
    });
    this.db = await this.mf.getD1Database('DB');

    const keyPair = await crypto.webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, [
      'sign',
      'verify',
    ]);
    const pkcs8 = await crypto.webcrypto.subtle.exportKey('pkcs8', keyPair.privateKey);

    this.env = {
      DB: this.db,
      ENVIRONMENT: 'test',
      APP_ORIGIN: 'https://jiasserver.pages.dev',
      PASSWORD_PEPPER: crypto.randomBytes(32).toString('hex'),
      LICENSE_HMAC_SECRET: crypto.randomBytes(32).toString('hex'),
      LEASE_ED25519_PRIVATE_KEY: Buffer.from(pkcs8).toString('base64'),
      EMAIL_PROVIDER: 'dev-outbox',
      EMAIL_FROM: 'noreply@jiasserver.pages.dev',
      PAYMENT_WEBHOOK_SECRET: crypto.randomBytes(32).toString('hex'),
    };

    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'db/migrations/0001_initial_schema.sql'),
      'utf8',
    );
    const seedSql = fs.readFileSync(
      path.resolve(process.cwd(), 'db/seeds/0001_dev_seed.sql'),
      'utf8',
    );

    for (const stmt of stripSqlComments(migrationSql)
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await this.db.prepare(stmt).run();
    }
    for (const stmt of stripSqlComments(seedSql)
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await this.db.prepare(stmt).run();
    }

    this.outbox = [];
    setTestEmailSink((msg) => this.outbox.push(msg));
  }

  async dispose(): Promise<void> {
    setTestEmailSink(null);
    await this.mf.dispose();
  }

  async seedAdmin(email: string, password: string, fullName = 'Test Admin'): Promise<string> {
    const { hashHex, saltHex, algorithm } = await hashPassword(password, this.env.PASSWORD_PEPPER!);
    const id = `usr_admin_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO users (
           id, email, password_hash, password_salt, password_algorithm,
           full_name, role, account_status, email_verified, email_verified_at,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'admin', 'active', 1, ?, ?, ?)`,
      )
      .bind(id, email.toLowerCase(), hashHex, saltHex, algorithm, fullName, now, now, now)
      .run();
    return id;
  }

  async dispatch(
    method: string,
    pathWithQuery: string,
    options: {
      body?: unknown;
      cookie?: string;
      csrfToken?: string;
      headers?: Record<string, string>;
      origin?: string;
      ip?: string;
    } = {},
  ): Promise<{ status: number; json: any; headers: Headers; setCookie: string | null }> {
    const url = new URL(`https://jiasserver.pages.dev${pathWithQuery}`);
    const headers = new Headers(options.headers);
    if (options.cookie) headers.set('Cookie', options.cookie);
    if (options.csrfToken) headers.set('X-CSRF-Token', options.csrfToken);
    if (options.origin) headers.set('Origin', options.origin);
    headers.set('CF-Connecting-IP', options.ip ?? '203.0.113.10');

    let initBody: string | undefined;
    if (options.body !== undefined) {
      headers.set('Content-Type', 'application/json');
      initBody = JSON.stringify(options.body);
    }

    const request = new Request(url.toString(), { method, headers, body: initBody });

    let matchedRoute: RouteEntry | null = null;
    const params: Record<string, string> = {};
    for (const r of ROUTES) {
      const m = url.pathname.match(r.pattern);
      if (m) {
        matchedRoute = r;
        r.paramNames.forEach((name, idx) => {
          params[name] = decodeURIComponent(m[idx + 1] ?? '');
        });
        break;
      }
    }

    const data: Record<string, unknown> = {};
    const ctx: any = {
      request,
      env: this.env,
      params,
      data,
      waitUntil: () => {},
      passThroughOnException: () => {},
      next: async () => {
        if (!matchedRoute) {
          return new Response(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'Not Found' } }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const handlerName =
          method === 'GET'
            ? 'onRequestGet'
            : method === 'POST'
              ? 'onRequestPost'
              : method === 'PATCH'
                ? 'onRequestPatch'
                : method === 'DELETE'
                  ? 'onRequestDelete'
                  : null;
        const fn = handlerName ? matchedRoute.mod[handlerName] : undefined;
        if (!fn) {
          return new Response('Method Not Allowed', { status: 405 });
        }
        return fn(ctx);
      },
    };

    const response = await apiMiddleware(ctx);
    const json = await response.clone().json().catch(() => null);
    return {
      status: response.status,
      json,
      headers: response.headers,
      setCookie: response.headers.get('Set-Cookie'),
    };
  }
}

export function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}
