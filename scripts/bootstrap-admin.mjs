#!/usr/bin/env node
/**
 * Secure Admin Bootstrap Script
 * Creates or promotes the initial administrator account in Cloudflare D1 using
 * Web Crypto PBKDF2-HMAC-SHA256 + PASSWORD_PEPPER matching functions/_lib/crypto.ts.
 *
 * Usage (local D1):
 *   set ADMIN_EMAIL=admin@example.com
 *   set ADMIN_PASSWORD=<strong-password-10+-chars>
 *   set ADMIN_NAME=JIASS Operations Admin
 *   set PASSWORD_PEPPER=<value-from-.dev.vars>
 *   node scripts/bootstrap-admin.mjs --local
 *
 * For remote production D1, pass --remote after configuring production secrets.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function loadDevVarsIfLocal(isRemote) {
  if (isRemote) return;
  const devVarsPath = path.resolve(process.cwd(), '.dev.vars');
  if (!fs.existsSync(devVarsPath)) return;
  const lines = fs.readFileSync(devVarsPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    if (!process.env[k]) process.env[k] = v;
  }
}

async function hashPassword(password, pepper) {
  const saltBytes = crypto.randomBytes(16);
  const pepperedHex = crypto.createHmac('sha256', pepper).update(password).digest('hex');
  const key = await crypto.webcrypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pepperedHex),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const derived = await crypto.webcrypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100_000, hash: 'SHA-512' },
    key,
    256,
  );
  return {
    hashHex: Buffer.from(derived).toString('hex'),
    saltHex: saltBytes.toString('hex'),
  };
}

function sqlLiteral(val) {
  return `'${String(val).replace(/'/g, "''")}'`;
}

async function main() {
  const isRemote = process.argv.includes('--remote');
  loadDevVarsIfLocal(isRemote);

  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const fullName = (process.env.ADMIN_NAME || 'JIASS Operations Admin').trim();
  const pepper = process.env.PASSWORD_PEPPER || '';

  if (!email || !email.includes('@')) {
    console.error('Missing or invalid ADMIN_EMAIL environment variable.');
    process.exit(1);
  }
  if (password.length < 10) {
    console.error('ADMIN_PASSWORD must be at least 10 characters.');
    process.exit(1);
  }
  if (pepper.length < 16) {
    console.error('PASSWORD_PEPPER must be configured (min 16 chars, matching Cloudflare environment).');
    process.exit(1);
  }

  const { hashHex, saltHex } = await hashPassword(password, pepper);
  const nowIso = new Date().toISOString();
  const userId = `usr_admin_${crypto.randomUUID()}`;
  const dbName = isRemote ? 'jiass-db-prod' : 'jiass-db-local';

  const sql = `
INSERT INTO users (
  id, email, password_hash, password_salt, password_algorithm,
  full_name, role, account_status, email_verified, email_verified_at,
  created_at, updated_at
) VALUES (
  ${sqlLiteral(userId)},
  ${sqlLiteral(email)},
  ${sqlLiteral(hashHex)},
  ${sqlLiteral(saltHex)},
  'PBKDF2-HMAC-SHA512-100K',
  ${sqlLiteral(fullName)},
  'admin',
  'active',
  1,
  ${sqlLiteral(nowIso)},
  ${sqlLiteral(nowIso)},
  ${sqlLiteral(nowIso)}
)
ON CONFLICT(email) DO UPDATE SET
  password_hash = excluded.password_hash,
  password_salt = excluded.password_salt,
  role = 'admin',
  account_status = 'active',
  email_verified = 1,
  updated_at = excluded.updated_at;
`.trim();

  const tempSqlFile = path.resolve(process.cwd(), '.wrangler', 'bootstrap-admin.tmp.sql');
  fs.mkdirSync(path.dirname(tempSqlFile), { recursive: true });
  fs.writeFileSync(tempSqlFile, sql, 'utf8');

  try {
    const wranglerEntry = path.resolve(process.cwd(), 'node_modules/wrangler/bin/wrangler.js');
    const args = [wranglerEntry, 'd1', 'execute', dbName, isRemote ? '--remote' : '--local', `--file=${tempSqlFile}`];
    if (isRemote) args.push('--env', 'production');
    execFileSync(process.execPath, args, {
      stdio: 'inherit',
      shell: false,
    });
    console.log(`Admin account bootstrapped safely in ${dbName} for ${email}.`);
  } finally {
    if (fs.existsSync(tempSqlFile)) fs.unlinkSync(tempSqlFile);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
