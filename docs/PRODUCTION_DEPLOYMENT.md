# JIASS Emulator Optimizer — Cloudflare Production Deployment Runbook

**Target Origin:** `https://jiasserver.pages.dev`
**Stack:** Cloudflare Pages + Cloudflare Pages Functions + Cloudflare D1 (`DB`)
**Status:** Production Ready Configuration (Do **NOT** deploy until explicit release approval and all secrets are provisioned.)

---

## 1. Prerequisites

- Cloudflare account with **Cloudflare Pages Paid / Workers Paid plan recommended** (PBKDF2-HMAC-SHA512 at `210,000` iterations measures `110–175ms` in Miniflare `workerd`, exceeding Workers Free `10ms` CPU limits).
- Verified `wrangler` CLI (`pnpm exec wrangler login`).
- Valid production D1 database created in Cloudflare (`jiass-db-prod`), with its real UUID placed into [wrangler.toml](file:///d:/JiassServer/wrangler.toml) under `[[env.production.d1_databases]]` replacing `REPLACE_WITH_PRODUCTION_D1_DATABASE_ID`.

---

## 2. Cloudflare Environment Variables & Secrets Checklist

### Non-Secret Vars (`wrangler.toml` `[env.production.vars]`)
- `ENVIRONMENT = "production"`
- `APP_ORIGIN = "https://jiasserver.pages.dev"`
- `EMAIL_PROVIDER = "resend"` *(change from `"unconfigured"` once Resend domain & key are ready)*
- `EMAIL_FROM = "noreply@jiasserver.pages.dev"` *(must match a verified domain in Resend)*

### Encrypted Secrets (`pnpm exec wrangler pages secret put <NAME> --project-name=jiasserver`)
Never store or commit any of these values in git:
1. `PASSWORD_PEPPER` — 64-char random hex secret (`openssl rand -hex 32`)
2. `LICENSE_HMAC_SECRET` — 64-char random hex secret (`openssl rand -hex 32`)
3. `LEASE_ED25519_PRIVATE_KEY` — Base64 PKCS8 Ed25519 private key generated via `node scripts/sign-release-manifest.mjs keygen` *(put the matching SPKI public key into Agent `appsettings.json` -> `Cloud:LeaseEd25519PublicKeyBase64`)*
4. `EMAIL_API_KEY` — Resend API key (`re_...`)
5. `PAYMENT_WEBHOOK_SECRET` — Payment gateway signing secret *(required once gateway is selected; `/api/webhooks/payment` fails closed with `503` while unset)*

---

## 3. Production Database Migration & Admin Bootstrap

1. Apply D1 schema migration cleanly to production D1:
   ```powershell
   pnpm exec wrangler d1 migrations apply jiass-db-prod --remote --env production
   ```
2. Seed initial `plans` rows only (do **NOT** run dev test fixtures cleanly unless reviewed; inspect [0001_dev_seed.sql](file:///d:/JiassServer/db/seeds/0001_dev_seed.sql)).
3. Bootstrap the first Admin account out-of-band using [bootstrap-admin.mjs](file:///d:/JiassServer/scripts/bootstrap-admin.mjs):
   ```powershell
   node scripts/bootstrap-admin.mjs --email admin@yourdomain.com --name "JIASS Operations" --remote --db jiass-db-prod
   ```

---

## 4. Build, Release Signing & Cloudflare Pages Deploy

1. Build all frontend packages and run final checks:
   ```powershell
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build:web
   ```
2. Package Windows Agent MSI and sign release metadata (Ed25519):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package-release.ps1 -Version 1.0.0
   node scripts/sign-release-manifest.mjs sign artifacts/release/release-metadata-1.0.0.json <offline-release-private.pem>
   ```
   *(Optional/Recommended: sign `JiassEmulatorOptimizer-1.0.0-win-x64.msi` with your Authenticode OV/EV certificate via `signtool.exe` BEFORE computing final SHA-256 & Ed25519 manifest signature.)*
3. Deploy static Pages bundle + Functions ONLY when approved:
   ```powershell
   pnpm exec wrangler pages deploy apps/web/out --project-name=jiasserver --branch=main
   ```

---

## 5. Health Verification & Rollback

- Verify deployment health:
  - `GET https://jiasserver.pages.dev/api/health` -> expect HTTP `200`, `{ "ok": true, "data": { "status": "healthy" } }`.
  - Verify `GET https://jiasserver.pages.dev/api/plans` returns active plans.
  - Verify `POST https://jiasserver.pages.dev/api/auth/register` sends a real email via Resend.
- **Rollback:** Use **Cloudflare Pages Dashboard -> Deployments -> Rollback to previous deployment** for instant zero-downtime edge rollback of `apps/web/out` + `functions/`.
