import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractSessionCookie, TestPagesHarness } from './helpers/pages-harness';

describe('Cloudflare Pages Functions + D1 Backend Integration', () => {
  const app = new TestPagesHarness();
  let adminCookie = '';
  let adminCsrf = '';

  let customerACookie = '';
  let customerACsrf = '';
  let customerBCookie = '';
  let customerBCsrf = '';

  let sharedLicenseKey = '';
  let sharedLicenseId = '';
  let deviceA1Id = '';
  let deviceA1Secret = '';

  beforeAll(async () => {
    await app.init();
    await app.seedAdmin('ops-admin@jiasserver.pages.dev', 'AdminStrongPass!2026');
  });

  afterAll(async () => {
    await app.dispose();
  });

  it('verifies all 14 required D1 tables and health endpoint', async () => {
    const health = await app.dispatch('GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.json.data.status).toBe('healthy');

    const tablesRes = await app.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all<{ name: string }>();
    const names = new Set((tablesRes.results ?? []).map((r) => r.name));
    for (const required of [
      'users',
      'sessions',
      'licenses',
      'plans',
      'devices',
      'subscriptions',
      'payments',
      'activations',
      'agent_releases',
      'audit_logs',
      'auth_tokens',
      'rate_limits',
      'support_tickets',
      'support_messages',
    ]) {
      expect(names.has(required)).toBe(true);
    }

    const plans = await app.dispatch('GET', '/api/plans');
    expect(plans.status).toBe(200);
    expect(plans.json.data.plans.length).toBeGreaterThanOrEqual(3);
  });

  it('registers Customer A & B with hashed passwords and requires real single-use email verification', async () => {
    const regA = await app.dispatch('POST', '/api/auth/register', {
      ip: '203.0.113.21',
      body: {
        fullName: 'Customer Alpha',
        email: 'alpha@example.com',
        password: 'AlphaPassword!2026',
      },
    });
    expect(regA.status).toBe(201);
    expect(regA.json.data.emailVerified).toBe(false);

    // Ensure plaintext password is never stored in D1
    const rawUser = await app.db
      .prepare('SELECT password_hash, password_salt FROM users WHERE email = ?')
      .bind('alpha@example.com')
      .first<{ password_hash: string; password_salt: string }>();
    expect(rawUser?.password_hash).not.toContain('AlphaPassword');
    expect(rawUser?.password_hash.length).toBe(64);
    expect(rawUser?.password_salt.length).toBe(32);

    // Unverified login must be rejected
    const unverifiedLogin = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.21',
      body: { email: 'alpha@example.com', password: 'AlphaPassword!2026' },
    });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.json.error.code).toBe('AUTH_EMAIL_UNVERIFIED');

    // Verify using real token captured from dev email outbox
    const verifyMsg = app.outbox.find((m) => m.to === 'alpha@example.com' && m.kind === 'email_verify');
    expect(verifyMsg).toBeDefined();
    const token = new URL(verifyMsg!.actionUrl).searchParams.get('token')!;

    const verifyRes = await app.dispatch('POST', '/api/auth/verify-email', {
      ip: '203.0.113.21',
      body: { token },
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.json.data.verified).toBe(true);

    // Reusing the same verification token must fail
    const replayVerify = await app.dispatch('POST', '/api/auth/verify-email', {
      ip: '203.0.113.21',
      body: { token },
    });
    expect(replayVerify.status).toBe(400);
    expect(replayVerify.json.error.code).toBe('AUTH_TOKEN_EXPIRED');

    // Register & verify Customer B for isolation tests
    const regB = await app.dispatch('POST', '/api/auth/register', {
      ip: '203.0.113.22',
      body: {
        fullName: 'Customer Beta',
        email: 'beta@example.com',
        password: 'BetaPassword!2026',
      },
    });
    expect(regB.status).toBe(201);
    const verifyB = app.outbox.find((m) => m.to === 'beta@example.com' && m.kind === 'email_verify');
    const tokenB = new URL(verifyB!.actionUrl).searchParams.get('token')!;
    const verBRes = await app.dispatch('POST', '/api/auth/verify-email', {
      ip: '203.0.113.22',
      body: { token: tokenB },
    });
    expect(verBRes.status).toBe(200);
  });

  it('rejects invalid credentials, enforces rate limiting, and prevents SQL injection', async () => {
    const sqliLogin = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.33',
      body: { email: "' OR 1=1 --", password: 'anything' },
    });
    expect(sqliLogin.status).toBe(400);

    // Trigger per-IP+email rate limiting (max 5 attempts)
    for (let i = 0; i < 5; i += 1) {
      const bad = await app.dispatch('POST', '/api/auth/login', {
        ip: '203.0.113.44',
        body: { email: 'alpha@example.com', password: 'WrongPassword123!' },
      });
      expect(bad.status).toBe(401);
      expect(bad.json.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    }

    const rateLimited = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.44',
      body: { email: 'alpha@example.com', password: 'AlphaPassword!2026' },
    });
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.json.error.code).toBe('RATE_LIMITED');
  });

  it('logs in Customer A, Customer B & Admin with HttpOnly cookies and enforces CSRF & session expiration', async () => {
    const loginA = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.50',
      body: { email: 'alpha@example.com', password: 'AlphaPassword!2026' },
    });
    expect(loginA.status).toBe(200);
    expect(loginA.setCookie).toContain('HttpOnly');
    expect(loginA.setCookie).toContain('SameSite=Lax');
    expect(loginA.json.data.user.password_hash).toBeUndefined();
    customerACookie = extractSessionCookie(loginA.setCookie);
    customerACsrf = loginA.json.data.csrfToken;

    const loginB = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.51',
      body: { email: 'beta@example.com', password: 'BetaPassword!2026' },
    });
    expect(loginB.status).toBe(200);
    customerBCookie = extractSessionCookie(loginB.setCookie);
    customerBCsrf = loginB.json.data.csrfToken;

    const loginAdmin = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.52',
      body: { email: 'ops-admin@jiasserver.pages.dev', password: 'AdminStrongPass!2026' },
    });
    expect(loginAdmin.status).toBe(200);
    expect(loginAdmin.json.data.user.role).toBe('admin');
    adminCookie = extractSessionCookie(loginAdmin.setCookie);
    adminCsrf = loginAdmin.json.data.csrfToken;

    // Missing CSRF token must be blocked
    const noCsrf = await app.dispatch('POST', '/api/auth/logout', {
      cookie: customerACookie,
    });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.json.error.code).toBe('AUTH_CSRF_BLOCKED');

    // Cross-origin header must be blocked
    const badOrigin = await app.dispatch('POST', '/api/auth/logout', {
      cookie: customerACookie,
      csrfToken: customerACsrf,
      origin: 'https://evil-attacker.example',
    });
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.json.error.code).toBe('AUTH_CSRF_BLOCKED');

    // Session expiration enforcement
    const tempLogin = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.53',
      body: { email: 'alpha@example.com', password: 'AlphaPassword!2026' },
    });
    const tempCookie = extractSessionCookie(tempLogin.setCookie);
    const meOk = await app.dispatch('GET', '/api/auth/me', { cookie: tempCookie });
    expect(meOk.status).toBe(200);

    // Expire that specific session in D1
    await app.db
      .prepare(
        "UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = (SELECT id FROM sessions ORDER BY created_at DESC LIMIT 1)",
      )
      .run();
    const meExpired = await app.dispatch('GET', '/api/auth/me', { cookie: tempCookie });
    expect(meExpired.status).toBe(401);
  });

  it('supports password reset and revokes all active sessions', async () => {
    const extraLogin = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.60',
      body: { email: 'beta@example.com', password: 'BetaPassword!2026' },
    });
    const extraCookie = extractSessionCookie(extraLogin.setCookie);

    const forgot = await app.dispatch('POST', '/api/auth/forgot-password', {
      ip: '203.0.113.60',
      body: { email: 'beta@example.com' },
    });
    expect(forgot.status).toBe(200);

    // Anti-enumeration: nonexistent email returns identical 200
    const forgotMissing = await app.dispatch('POST', '/api/auth/forgot-password', {
      ip: '203.0.113.61',
      body: { email: 'nonexistent-user@example.com' },
    });
    expect(forgotMissing.status).toBe(200);

    const resetMail = [...app.outbox]
      .reverse()
      .find((m) => m.to === 'beta@example.com' && m.kind === 'password_reset');
    expect(resetMail).toBeDefined();
    const resetToken = new URL(resetMail!.actionUrl).searchParams.get('token')!;

    const resetRes = await app.dispatch('POST', '/api/auth/reset-password', {
      ip: '203.0.113.60',
      body: { token: resetToken, newPassword: 'BetaNewStrong!2026' },
    });
    expect(resetRes.status).toBe(200);

    // Prior Customer B sessions must now be revoked
    const oldSessionCheck = await app.dispatch('GET', '/api/auth/me', { cookie: extraCookie });
    expect(oldSessionCheck.status).toBe(401);

    // Re-login Customer B with new password
    const loginNew = await app.dispatch('POST', '/api/auth/login', {
      ip: '203.0.113.60',
      body: { email: 'beta@example.com', password: 'BetaNewStrong!2026' },
    });
    expect(loginNew.status).toBe(200);
    customerBCookie = extractSessionCookie(loginNew.setCookie);
    customerBCsrf = loginNew.json.data.csrfToken;
  });

  it('enforces server-side admin RBAC on /api/admin/*', async () => {
    const unauth = await app.dispatch('GET', '/api/admin/overview');
    expect(unauth.status).toBe(401);

    const custAttempt = await app.dispatch('GET', '/api/admin/overview', {
      cookie: customerACookie,
    });
    expect(custAttempt.status).toBe(403);
    expect(custAttempt.json.error.code).toBe('AUTH_FORBIDDEN');

    const custMutationAttempt = await app.dispatch('POST', '/api/admin/licenses/generate', {
      cookie: customerACookie,
      csrfToken: customerACsrf,
      body: { planId: 'plan_pro', count: 1 },
    });
    expect(custMutationAttempt.status).toBe(403);

    const adminOk = await app.dispatch('GET', '/api/admin/overview', {
      cookie: adminCookie,
    });
    expect(adminOk.status).toBe(200);
  });

  it('generates hashed license keys, claims, enforces atomic device limits, and rejects duplicates', async () => {
    // Generate unassigned license with max_devices = 2
    const genRes = await app.dispatch('POST', '/api/admin/licenses/generate', {
      cookie: adminCookie,
      csrfToken: adminCsrf,
      body: { planId: 'plan_pro', count: 1, maxDevices: 2, durationDays: 30 },
    });
    expect(genRes.status).toBe(201);
    sharedLicenseKey = genRes.json.data.generated[0].plaintextKey;
    sharedLicenseId = genRes.json.data.generated[0].id;
    expect(sharedLicenseKey).toMatch(/^JIASS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Confirm plaintext key is NOT stored in D1
    const dbLic = await app.db
      .prepare('SELECT license_key_hash, license_key_masked FROM licenses WHERE id = ?')
      .bind(sharedLicenseId)
      .first<{ license_key_hash: string; license_key_masked: string }>();
    expect(dbLic?.license_key_hash).not.toBe(sharedLicenseKey);
    expect(dbLic?.license_key_masked).toContain('••••');

    // Validate before claim
    const valRes = await app.dispatch('POST', '/api/licenses/validate', {
      body: { licenseKey: sharedLicenseKey },
    });
    expect(valRes.status).toBe(200);
    expect(valRes.json.data.valid).toBe(true);

    // Customer A claims the license
    const claimRes = await app.dispatch('POST', '/api/customer/licenses/claim', {
      cookie: customerACookie,
      csrfToken: customerACsrf,
      body: { licenseKey: sharedLicenseKey },
    });
    expect(claimRes.status).toBe(200);

    // Customer B cannot re-claim the claimed license
    const claimB = await app.dispatch('POST', '/api/customer/licenses/claim', {
      cookie: customerBCookie,
      csrfToken: customerBCsrf,
      body: { licenseKey: sharedLicenseKey },
    });
    expect(claimB.status).toBe(409);

    const fp1 = crypto.createHash('sha256').update('RIG-ONE-UUID').digest('hex');
    const fp2 = crypto.createHash('sha256').update('RIG-TWO-UUID').digest('hex');
    const fp3 = crypto.createHash('sha256').update('RIG-THREE-UUID').digest('hex');

    // Activate PC 1
    const act1 = await app.dispatch('POST', '/api/agent/activate', {
      ip: '203.0.113.70',
      body: {
        licenseKey: sharedLicenseKey,
        fingerprintHash: fp1,
        machineName: 'ALPHA-PC-1',
        osVersion: 'Windows 11 24H2',
        agentVersion: '1.0.0',
      },
    });
    expect(act1.status).toBe(200);
    expect(act1.json.data.licenseLeaseJwt).toBeTruthy();
    deviceA1Id = act1.json.data.deviceId;
    deviceA1Secret = act1.json.data.deviceSecret;

    // Duplicate registration of PC 1 reuses existing slot without consuming seat 2
    const act1Dup = await app.dispatch('POST', '/api/agent/activate', {
      ip: '203.0.113.70',
      body: {
        licenseKey: sharedLicenseKey,
        fingerprintHash: fp1,
        machineName: 'ALPHA-PC-1',
        osVersion: 'Windows 11 24H2',
        agentVersion: '1.0.0',
      },
    });
    expect(act1Dup.status).toBe(200);
    expect(act1Dup.json.data.reusedExistingSlot).toBe(true);
    expect(act1Dup.json.data.deviceId).toBe(deviceA1Id);
    deviceA1Secret = act1Dup.json.data.deviceSecret;

    // Concurrently attempt PC 2 and PC 3 on the remaining single seat -> strictly 1 succeeds, 1 hits 409
    const [race2, race3] = await Promise.all([
      app.dispatch('POST', '/api/agent/activate', {
        ip: '203.0.113.71',
        body: {
          licenseKey: sharedLicenseKey,
          fingerprintHash: fp2,
          machineName: 'ALPHA-PC-2',
          osVersion: 'Windows 11 24H2',
          agentVersion: '1.0.0',
        },
      }),
      app.dispatch('POST', '/api/agent/activate', {
        ip: '203.0.113.72',
        body: {
          licenseKey: sharedLicenseKey,
          fingerprintHash: fp3,
          machineName: 'ALPHA-PC-3',
          osVersion: 'Windows 11 24H2',
          agentVersion: '1.0.0',
        },
      }),
    ]);

    const statuses = [race2.status, race3.status].sort();
    expect(statuses).toEqual([200, 409]);

    const rejected = race2.status === 409 ? race2 : race3;
    expect(rejected.json.error.code).toBe('LIC_DEVICE_LIMIT_REACHED');

    // Verify activation history recorded in activations table
    const actLog = await app.dispatch('GET', '/api/admin/activations', { cookie: adminCookie });
    expect(actLog.status).toBe(200);
    expect(actLog.json.data.activations.length).toBeGreaterThanOrEqual(4);
  });

  it('enforces customer data isolation, license revocation, and license expiration', async () => {
    // Customer B cannot see Customer A's licenses or devices
    const licB = await app.dispatch('GET', '/api/customer/licenses', { cookie: customerBCookie });
    expect(licB.status).toBe(200);
    expect(licB.json.data.licenses).toHaveLength(0);

    const devB = await app.dispatch('GET', '/api/customer/devices', { cookie: customerBCookie });
    expect(devB.status).toBe(200);
    expect(devB.json.data.devices).toHaveLength(0);

    // Customer B cannot revoke Customer A's device
    const crossRevoke = await app.dispatch(
      'POST',
      `/api/customer/devices/${encodeURIComponent(deviceA1Id)}/revoke`,
      { cookie: customerBCookie, csrfToken: customerBCsrf },
    );
    expect(crossRevoke.status).toBe(404);
    expect(crossRevoke.json.error.code).toBe('DEV_NOT_FOUND');

    // Admin revokes shared license -> heartbeat immediately reflects licenseValid: false
    const revLic = await app.dispatch('PATCH', `/api/admin/licenses/${encodeURIComponent(sharedLicenseId)}`, {
      cookie: adminCookie,
      csrfToken: adminCsrf,
      body: { status: 'revoked', revokeReason: 'Test revocation' },
    });
    expect(revLic.status).toBe(200);

    const hb = await app.dispatch('POST', '/api/agent/heartbeat', {
      headers: { Authorization: `Agent ${deviceA1Id}:${deviceA1Secret}` },
      body: { agentVersion: '1.0.1' },
    });
    expect(hb.status).toBe(200);
    expect(hb.json.data.licenseValid).toBe(false);
    expect(hb.json.data.licenseStatus).toBe('revoked');

    // Generate expired license -> validate & activate must reject as LIC_EXPIRED
    const genExp = await app.dispatch('POST', '/api/admin/licenses/generate', {
      cookie: adminCookie,
      csrfToken: adminCsrf,
      body: { planId: 'plan_basic', count: 1, customerEmail: 'alpha@example.com', durationDays: 1 },
    });
    const expId = genExp.json.data.generated[0].id;
    const expKey = genExp.json.data.generated[0].plaintextKey;
    await app.db
      .prepare("UPDATE licenses SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?")
      .bind(expId)
      .run();

    const valExp = await app.dispatch('POST', '/api/licenses/validate', {
      body: { licenseKey: expKey },
    });
    expect(valExp.status).toBe(200);
    expect(valExp.json.data.valid).toBe(false);
    expect(valExp.json.data.status).toBe('expired');

    const actExp = await app.dispatch('POST', '/api/agent/activate', {
      ip: '203.0.113.88',
      body: {
        licenseKey: expKey,
        fingerprintHash: crypto.createHash('sha256').update('EXPIRED-PC').digest('hex'),
        machineName: 'EXP-PC',
        osVersion: 'Windows 11',
        agentVersion: '1.0.0',
      },
    });
    expect(actExp.status).toBe(403);
    expect(actExp.json.error.code).toBe('LIC_EXPIRED');

    // Logout Customer A and verify session revoked
    const logoutRes = await app.dispatch('POST', '/api/auth/logout', {
      cookie: customerACookie,
      csrfToken: customerACsrf,
    });
    expect(logoutRes.status).toBe(200);
    const afterLogout = await app.dispatch('GET', '/api/auth/me', { cookie: customerACookie });
    expect(afterLogout.status).toBe(401);
  });

  it('neutralizes SQL injection attempts in admin search queries', async () => {
    const res = await app.dispatch(
      'GET',
      `/api/admin/users?q=${encodeURIComponent("' OR '1'='1' --")}`,
      { cookie: adminCookie },
    );
    expect(res.status).toBe(200);
    expect(res.json.data.users).toHaveLength(0);
  });

  it('enforces payment webhook HMAC verification, fails closed without secret, and prevents duplicate license issuance', async () => {
    const webhookBody = JSON.stringify({
      externalEventId: 'evt_test_idempotent_001',
      provider: 'stripe',
      eventType: 'payment.succeeded',
      userEmail: 'beta@example.com',
      planId: 'plan_pro',
      amountCents: 1900,
      currency: 'USD',
      billingInterval: 'monthly',
    });

    const ts = Math.floor(Date.now() / 1000);
    const secret = app.env.PAYMENT_WEBHOOK_SECRET!;
    const validSig = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${webhookBody}`)
      .digest('hex');

    // 1. Fails closed when PAYMENT_WEBHOOK_SECRET is absent
    const originalSecret = app.env.PAYMENT_WEBHOOK_SECRET;
    app.env.PAYMENT_WEBHOOK_SECRET = '';
    const unconfiguredRes = await app.dispatch('POST', '/api/webhooks/payment', {
      headers: { 'X-Payment-Signature': `t=${ts},v1=${validSig}` },
      body: JSON.parse(webhookBody),
    });
    expect(unconfiguredRes.status).toBe(503);
    app.env.PAYMENT_WEBHOOK_SECRET = originalSecret;

    // 2. Rejects forged / stale signatures
    const badSigRes = await app.dispatch('POST', '/api/webhooks/payment', {
      headers: { 'X-Payment-Signature': `t=${ts},v1=${'0'.repeat(64)}` },
      body: JSON.parse(webhookBody),
    });
    expect(badSigRes.status).toBe(401);

    const beforeCountRow = await app.db
      .prepare('SELECT COUNT(*) AS cnt FROM licenses l INNER JOIN users u ON u.id = l.user_id WHERE u.email = ?')
      .bind('beta@example.com')
      .first<{ cnt: number }>();
    const beforeCount = Number(beforeCountRow?.cnt ?? 0);

    // 3. First valid webhook delivery issues exactly 1 license
    const okRes = await app.dispatch('POST', '/api/webhooks/payment', {
      headers: { 'X-Payment-Signature': `t=${ts},v1=${validSig}` },
      body: JSON.parse(webhookBody),
    });
    expect(okRes.status).toBe(201);
    expect(okRes.json.data.processed).toBe(true);
    expect(okRes.json.data.deduplicated).toBe(false);
    const issuedLicenseId = okRes.json.data.licenseId as string;

    // 4. Duplicate webhook replay MUST deduplicate and MUST NOT grant a duplicate license
    const replayRes = await app.dispatch('POST', '/api/webhooks/payment', {
      headers: { 'X-Payment-Signature': `t=${ts},v1=${validSig}` },
      body: JSON.parse(webhookBody),
    });
    expect(replayRes.status).toBe(200);
    expect(replayRes.json.data.deduplicated).toBe(true);

    const afterCountRow = await app.db
      .prepare('SELECT COUNT(*) AS cnt FROM licenses l INNER JOIN users u ON u.id = l.user_id WHERE u.email = ?')
      .bind('beta@example.com')
      .first<{ cnt: number }>();
    expect(Number(afterCountRow?.cnt ?? 0)).toBe(beforeCount + 1);

    // 5. Refund webhook revokes the issued license
    const refundBody = JSON.stringify({
      externalEventId: 'evt_test_refund_001',
      provider: 'stripe',
      eventType: 'payment.refunded',
      userEmail: 'beta@example.com',
      planId: 'plan_pro',
      amountCents: 1900,
      currency: 'USD',
      billingInterval: 'monthly',
    });
    const refundSig = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${refundBody}`)
      .digest('hex');

    const refundRes = await app.dispatch('POST', '/api/webhooks/payment', {
      headers: { 'X-Payment-Signature': `t=${ts},v1=${refundSig}` },
      body: JSON.parse(refundBody),
    });
    expect(refundRes.status).toBe(201);
    const revokedRow = await app.db
      .prepare('SELECT status FROM licenses WHERE id = ?')
      .bind(issuedLicenseId)
      .first<{ status: string }>();
    expect(revokedRow?.status).toBe('revoked');
  });

  it('supports Free Beta Mode auto-verification and single free self-claim license when FREE_ACCESS_MODE=true', async () => {
    const prevMode = app.env.FREE_ACCESS_MODE;
    const prevEmail = app.env.EMAIL_PROVIDER;
    app.env.FREE_ACCESS_MODE = 'true';
    app.env.EMAIL_PROVIDER = 'unconfigured';

    try {
      const plansRes = await app.dispatch('GET', '/api/plans');
      expect(plansRes.status).toBe(200);
      expect(plansRes.json.data.freeAccessMode).toBe(true);

      // Register while email provider is unconfigured -> auto-verified in free testing mode
      const regFree = await app.dispatch('POST', '/api/auth/register', {
        ip: '203.0.113.199',
        body: {
          fullName: 'Free Beta Tester',
          email: 'freebeta@example.com',
          password: 'FreeTesterPass!2026',
        },
      });
      expect(regFree.status).toBe(201);
      expect(regFree.json.data.emailVerified).toBe(true);

      const loginFree = await app.dispatch('POST', '/api/auth/login', {
        ip: '203.0.113.199',
        body: { email: 'freebeta@example.com', password: 'FreeTesterPass!2026' },
      });
      expect(loginFree.status).toBe(200);
      const freeCookie = extractSessionCookie(loginFree.setCookie);
      const freeCsrf = loginFree.json.data.csrfToken;

      // Claim 1 free beta license
      const claim1 = await app.dispatch('POST', '/api/customer/licenses/claim-free', {
        cookie: freeCookie,
        csrfToken: freeCsrf,
      });
      expect(claim1.status).toBe(201);
      expect(claim1.json.data.plaintextKey).toMatch(/^JIASS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(claim1.json.data.license.maxDevices).toBeGreaterThanOrEqual(3);

      // Second free claim by same user must fail cleanly (409)
      const claim2 = await app.dispatch('POST', '/api/customer/licenses/claim-free', {
        cookie: freeCookie,
        csrfToken: freeCsrf,
      });
      expect(claim2.status).toBe(409);

      // Switching FREE_ACCESS_MODE=false disables free claims immediately (403)
      app.env.FREE_ACCESS_MODE = 'false';
      const closedClaim = await app.dispatch('POST', '/api/customer/licenses/claim-free', {
        cookie: customerBCookie,
        csrfToken: customerBCsrf,
      });
      expect(closedClaim.status).toBe(403);
    } finally {
      app.env.FREE_ACCESS_MODE = prevMode;
      app.env.EMAIL_PROVIDER = prevEmail;
    }
  });
});
