# JIASS Emulator Optimizer — Production Security Audit

**Audit Date:** 2026-12-03
**Scope:** Full Code & Architecture Security Review (Cloudflare Pages Functions, D1 SQLite, Next.js `apps/web`, React `apps/local-dashboard`, `.NET 10` Windows Agent, WiX v5 Installer)
**Disclosure:** This is an engineering and static/integration security review performed during Phase 7 development. **No external third-party penetration test was conducted.**

---

## 1. Security Controls Verified

| Domain | Mechanism Implemented | Verification Evidence |
|---|---|---|
| **Authentication (Cloud)** | PBKDF2-HMAC-SHA512 (`210,000` iterations) + `HMAC-SHA256(PASSWORD_PEPPER)` | Observed in [functions/_lib/crypto.ts](file:///d:/JiassServer/functions/_lib/crypto.ts) & Miniflare `workerd` benchmark |
| **Session & CSRF (Cloud)** | `HttpOnly; SameSite=Lax` cookies, D1 SHA-256 session hashes, constant-time `X-CSRF-Token` + `Origin`/`Referer` guard | Verified in [tests/backend.integration.test.ts](file:///d:/JiassServer/tests/backend.integration.test.ts) |
| **Admin RBAC & D1 SQL** | Server-side `requireAdmin` + `env.DB.prepare(...).bind(...)` parameterized queries | Verified across all `/api/admin/*` routes + SQLi tests |
| **License Key & Device Seat Integrity** | Plaintext key shown once; stored via `HMAC-SHA256(LICENSE_HMAC_SECRET)` + atomic conditional `INSERT ... SELECT` + `uq_devices_active_fp` | Verified under concurrency test |
| **Payment Webhook Idempotency** | Constant-time HMAC-SHA256 (`X-Payment-Signature`), 300s replay tolerance, `external_event_id UNIQUE`, fail-closed `503` without secret | Verified in [functions/_lib/payment-service.ts](file:///d:/JiassServer/functions/_lib/payment-service.ts) & integration test |
| **Host / Origin / LAN Isolation (Agent)** | Default `127.0.0.1:4545` loopback; non-`0.0.0.0` validated private IPv4 binding only when LAN enabled; `Host`/`Origin`/`Sec-Fetch-Site` check | Verified in [SecurityAndLoggingTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/SecurityAndLoggingTests.cs) & [LanPairingAndWebSocketTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/LanPairingAndWebSocketTests.cs) |
| **LAN Pairing & WebSockets** | CSPRNG 6-digit single-use salted SHA-256 code (`120s` TTL, 5-attempt lockout), secret-free QR URL, Host approve/reject, WS `Origin` check + `4001` close on revocation | Verified in [LanPairingAndWebSocketTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/LanPairingAndWebSocketTests.cs) |
| **DPAPI & Log Redaction** | AES-level Windows DPAPI (`ProtectedData` + purpose-bound SHA-256 entropy); rolling logs redact tokens/keys/cookies | Verified in [SecurityAndLoggingTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/SecurityAndLoggingTests.cs) & [CloudLicenseAndUpdateTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/CloudLicenseAndUpdateTests.cs) |
| **Optimization & Backups** | `BluestacksConfParser` whitelisted `v5.x` keys, `EMU_STOP_REQUIRED` stop check, mandatory pre-change SHA-256 backup + post-write verification + automatic rollback | Verified in [OptimizationAndBackupTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/OptimizationAndBackupTests.cs) |
| **Update Integrity & Cloud Lease** | `Ed25519` SPKI verification of `licenseLeaseJwt` and release manifests (`version\|channel\|fileName\|sha256\|minOsVersion`), anti-downgrade, HTTPS-only URLs, SHA-256 byte check, zero embedded private keys | Verified in [CloudLicenseAndUpdateTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/CloudLicenseAndUpdateTests.cs) |
| **Static SPA Hosting & Headers** | `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`, `/api/*` excluded from SPA fallback | Verified in [Program.cs](file:///d:/JiassServer/apps/agent/src/Jiass.Agent/Program.cs) & [CloudLicenseAndUpdateTests.cs](file:///d:/JiassServer/apps/agent/tests/Jiass.Agent.Tests/CloudLicenseAndUpdateTests.cs) |
| **Installer ACLs** | WiX v5 provisions `%ProgramData%\JIASS\Agent` & `secrets`/`backups` with `SYSTEM` + `Administrators` `GenericAll`; `Permanent="yes"` preserves backups on upgrade | Verified in [Package.wxs](file:///d:/JiassServer/installer/wix/Package.wxs) |

---

## 2. Security Audit Findings & Resolution Status

| ID | Severity | Affected Component | Description | Recommended Fix | Status |
|---|---|---|---|---|---|
| **SEC-01** | **High** | `Program.cs` (`MapFallbackToFile`) | Unconstrained `MapFallbackToFile("index.html")` could shadow unmatched `/api/*` or `/ws/*` routes with HTTP `200` HTML. | Constrain fallback regex `^(?!(?:api\|ws)(?:/\|$)).*$` and return JSON `404` for unknown API paths. | **Fixed & Verified** (`HttpPhase7Endpoints` test) |
| **SEC-02** | **High** | `apps/local-dashboard` (`local-demo-context.tsx`, `LicenseInfoPage.tsx`) | Demo license / preview fallback toggles were reachable in production bundles. | Gate offline demo mode strictly behind `import.meta.env.DEV`; wire real `/api/agent/license/*` and `/api/agent/updates/*`; scan built `dist/` for demo/secret strings. | **Fixed & Verified** |
| **SEC-03** | **High** | `functions/_lib/payment-service.ts`, `functions/api/webhooks/payment.ts` | Future payment webhooks could grant duplicate licenses on replay or lack secret fail-closed enforcement. | Require HMAC-SHA256 + 300s timestamp replay window, fail closed (`503`) without `PAYMENT_WEBHOOK_SECRET`, and enforce `external_event_id UNIQUE` idempotency. | **Fixed & Verified** (`backend.integration.test.ts`) |
| **SEC-04** | **Medium** | `apps/agent` Static Hosting | Embedded Local Dashboard HTML lacked an explicit HTTP `Content-Security-Policy` header. | Inject strict CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`) on non-API responses in [Program.cs](file:///d:/JiassServer/apps/agent/src/Jiass.Agent/Program.cs). | **Fixed & Verified** |
| **SEC-05** | **Medium** | Windows LAN Transport (`http://<lan-ip>:4545`) | Plain HTTP over local Wi-Fi lacks TLS wire encryption; self-signed LAN certs cause mobile browser friction (`wss://` failures without Root CA install). | Default strictly to `loopback_only`, bind only RFC1918 private NICs on opt-in, display explicit HTTP transport notice in UI, and scope Firewall to `Private,Domain` `LocalSubnet`. Optional local TLS remains future hardening. | **Mitigated / Documented** |
| **SEC-06** | **Medium** | Windows Session 0 Interactive Helper | Unverified `CreateProcessAsUserW`Session 0 elevation bridge could introduce session-crossing privilege bugs. | Keep remote/Session 0 interactive emulator launch/restart disabled (`501 session0_blocked`) until a dedicated audited IPC helper is built and tested in Session 0. | **Fail-Closed by Design** |
| **SEC-07** | **Low (Pre-Release)** | `JiassEmulatorOptimizer-1.0.0-win-x64.msi` | `.msi` package has cryptographic `SHA-256` & `Ed25519` manifest support, but is **not Authenticode-signed** because no commercial OV/EV code-signing certificate is configured in this workspace. | Sign MSI with `signtool.exe` using an EV/OV certificate prior to public internet distribution (`authenticodeSigned` accurately reported `false`). | **Open (Requires Stakeholder Certificate)** |
| **SEC-08** | **Low (Pre-Release)** | Production External Secrets | `EMAIL_API_KEY` (Resend) and `PAYMENT_WEBHOOK_SECRET` are intentionally unset in workspace config; `CLOUDFLARE` secrets (`PASSWORD_PEPPER`, `LICENSE_HMAC_SECRET`, `LEASE_ED25519_PRIVATE_KEY`) must be provisioned per `wrangler pages secret put`. | Provision secrets directly via Cloudflare dashboard/CLI prior to live launch; never commit secrets to git. | **Open (Deployment Checklist)** |

---

## 3. Summary

Zero unmitigated **Critical** or **High** vulnerabilities remain in code. Remaining pre-launch operational items (**SEC-07** Authenticode certificate, **SEC-08** Cloudflare production secrets, and manual elevated VM/LAN physical testing) are explicitly tracked as release gates in [RELEASE_CHECKLIST.md](file:///d:/JiassServer/docs/RELEASE_CHECKLIST.md).
