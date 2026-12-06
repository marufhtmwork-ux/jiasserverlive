# JIASS Emulator Optimizer — Security Architecture

## 1. Security Mandate & Non-Negotiable Rules

1. **No Stealth Behavior:** The Windows Agent runs visibly as `JiassAgentService` (`JIASS Emulator Optimizer Agent`) in `services.msc` and Add/Remove Programs.
2. **No Unrestricted Shell Execution:** Neither Cloudflare Pages Functions nor the Windows Agent Local API ever execute arbitrary shell strings (`cmd.exe` / `powershell` string interpolation).
3. **Authenticate Every Local & Cloud Operation:** Loopback (`127.0.0.1`) is never trusted unconditionally. All protected Cloud APIs and Local APIs validate session authentication, authorization, and CSRF protections.
4. **Zero Database Credentials in Frontend or Agent:** Cloudflare D1 bindings (`env.DB`) and encrypted secrets exist ONLY inside Cloudflare Pages Functions server-side runtime (`functions/`). Browser JS and the Windows Agent never hold database credentials.
5. **Never Commit Secrets or API Tokens:** Cloudflare API tokens, GitHub PATs, webhook signing secrets, and private keys are NEVER stored inside repository source, docs, or `.git` history — only in Cloudflare encrypted environment secrets (`wrangler pages secret put`) and gitignored local `.dev.vars`.
6. **Pre-Change Backup Guarantee:** Every optimization profile application creates a SHA-256 checksummed config backup first.

---

## 2. Threat Model (STRIDE Summary)

| Threat | Vector | Mitigation |
| --- | --- | --- |
| **Credential Stuffing & Auth Abuse** | Brute-force login, password reset flooding, registration spam | D1 `rate_limits` throttling + per-IP/email exponential cooldowns + PBKDF2-HMAC-SHA256 (100,000 iterations, per-user CSPRNG salt). |
| **Session Hijacking & XSS Token Theft** | Malicious script reads session token from `localStorage` | Session tokens stored strictly in **`HttpOnly; Secure; SameSite=Lax`** cookies; DB stores SHA-256 hash (`sessions.token_hash`) only; CSP headers on Pages. |
| **CSRF on Cloud & Local APIs** | Cross-site form/fetch submits mutation using victim's cookie | Cloud: server-bound `sessions.csrf_secret` + `X-CSRF-Token` validation + `Origin`/`Referer` enforcement (`https://jiasserver.pages.dev`). Local: strict `Host` + `Origin` + `SameSite=Strict` + authenticated local session. |
| **SQL Injection (D1)** | Crafted payloads tamper with SQL queries | Mandatory parameterized prepared statements (`env.DB.prepare(...).bind(...)`) + Zod schema validation on all inputs. |
| **Admin Privilege Escalation** | Customer tampers with registration/profile payload or calls `/api/admin/*` | Registration hardcodes `role = 'customer'`; Admin middleware re-queries `users.role` and `users.account_status` from D1 via validated `sessions`; non-admin receives `403 AUTH_FORBIDDEN`. |
| **License Sharing Race Condition** | Two PCs call `/api/agent/activate` simultaneously at `max_devices` | Atomic D1 `env.DB.batch([...])` conditional SQL checking active device count `< max_devices` + unique partial index `uq_devices_active_fp`. |
| **Offline License Forgery** | Tampering with Agent disk files to bypass expiration/revocation | License Lease JWT signed with cloud **Ed25519 private key** (Cloudflare secret); Agent embeds only **Ed25519 public key** + binds lease to DPAPI-encrypted `device_id` + fingerprint + short TTL + heartbeat check. |
| **Unauthorized LAN Access** | Rogue device on shared Wi-Fi connects to `http://<lan-ip>:4545` | 6-digit OTP + QR pairing (120s TTL), 5-attempt lockout, revocable `PairedClient` tokens, Windows Firewall scoped to **Private/Domain** profiles (never Public Wi-Fi). |
| **Command / Path Injection (Agent)** | Malicious `instanceId` or settings alters arbitrary Windows files | Strict regex allowlist (`^[A-Za-z0-9_-]{1,64}$`), canonical path checks inside discovered emulator directory, parameterized Win32/`ProcessStartInfo` args. |
| **Malicious Agent Update / MITM** | Swapped installer/update binary | HTTPS transport + **SHA-256 checksum** + **Ed25519 detached signature** + **Windows Authenticode signature** verified before applying update. |

---

## 3. Cloud Authentication & Authorization Architecture (Cloudflare + D1)

### 3.1 Password Hashing (`Web Crypto API` — OWASP Aligned & Benchmarked)
- Uses HMAC-SHA256 server peppering (`PASSWORD_PEPPER` stored in encrypted Cloudflare secrets) followed by Web Crypto **`PBKDF2-HMAC-SHA512` at 210,000 iterations** (matching current OWASP Password Storage Cheat Sheet guidance for PBKDF2-HMAC-SHA512) with a unique 16-byte CSPRNG salt per user.
- Benchmarked inside actual Cloudflare `workerd` (Miniflare): `115–147ms` per derivation vs `262ms` for 600k SHA-256. *(Operational note: Cloudflare Workers Free plans enforce a 10ms CPU limit; Workers Paid is recommended for production auth workloads.)*
- Password verification uses constant-time byte-by-byte XOR comparison (`constantTimeEqual`).

### 3.2 Session Management & Cookies
- Upon login, Pages Functions generates a 32-byte random opaque session token + separate `csrf_secret`.
- Only `SHA-256(token)` is persisted in `sessions.token_hash`.
- Cookie attributes in production (`https://jiasserver.pages.dev`):
  `Set-Cookie: jiass_session=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800` (+ `Secure` automatically when `https:`).
- Password reset and account suspension immediately revoke all rows in `sessions` for that `user_id`. Changing password via Customer Settings revokes all OTHER active sessions.

### 3.3 Email Verification & Password Reset
- Verification and password reset generate 32-byte CSPRNG tokens stored hashed (`SHA-256`) in `auth_tokens` with short expiration (24h for email verification, 30m for password reset) and `used_at` single-use enforcement.
- Outbound email supports Resend HTTP API when `EMAIL_PROVIDER=resend` + `EMAIL_API_KEY` are configured, or a strictly local/test `dev-outbox` adapter (`ENVIRONMENT=local|test`). Production deployments without `EMAIL_API_KEY` never fake-verify emails.
- Forgot-password and resend-verification always return generic `200 OK` responses to prevent account enumeration.

### 3.4 Role-Based Access Control (RBAC) & Admin Bootstrap
- Every protected `/api/*` Pages Function executes `requireAuth` resolving `sessions` joined to `users` (checking `revoked_at IS NULL`, `expires_at > now`, and `account_status = 'active'`).
- Admin endpoints under `/api/admin/*` additionally enforce `user.role === 'admin'` via `requireAdmin` and log mutations to `audit_logs`.
- Initial administrator accounts are provisioned exclusively via [scripts/bootstrap-admin.mjs](file:///d:/JiassServer/scripts/bootstrap-admin.mjs) (zero hardcoded admin credentials in source or seeds).

### 3.5 Cloudflare Secrets Management
- Production secrets stored solely via Cloudflare encrypted secrets (`wrangler pages secret put`):
  - `LICENSE_HMAC_SECRET` (HMAC pepper for `licenses.license_key_hash`)
  - `LEASE_ED25519_PRIVATE_KEY` (PKCS8 private key for signing Agent License Leases)
  - `PAYMENT_WEBHOOK_SECRET` (Payment provider webhook verification)
  - `EMAIL_API_KEY` (Outbound transactional email provider key)
- Local dev uses `.dev.vars` (strictly gitignored).

---

## 4. Windows Agent Security (`apps/agent`)

### 4.1 Phase 3 Implemented Local Controls
- **Strict Loopback Restriction:** Kestrel listens strictly on `IPAddress.Loopback` (`127.0.0.1`), and `AgentOptionsValidator` rejects `"0.0.0.0"`, `"*"`, `"::"`, or LAN IPs at startup until Phase 5 LAN pairing is implemented.
- **Host & Origin / DNS Rebinding Guard (`LocalSecurityMiddleware`):**
  - Requires `Host` matching `127.0.0.1:<port>`, `localhost:<port>`, or `[::1]:<port>` (`403 AUTH_INVALID_HOST` otherwise).
  - Validates `Origin` (rejecting `null` or external origins with `403 AUTH_CSRF_BLOCKED`) and rejects `Sec-Fetch-Site: cross-site`.
  - Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`, and `Referrer-Policy: no-referrer`.
- **CSRF & Constant-Time Readiness:** `RequestSecurityPolicy.ValidateStateChangingCsrf` enforces origin checks plus constant-time SHA-256 + `CryptographicOperations.FixedTimeEquals` comparison for future mutation endpoints (no state-changing or destructive local routes are exposed in Phase 3).
- **Windows DPAPI Secret Storage (`DpapiSecretProtector` / `DpapiSecretStore`):**
  - Protects local secrets via `System.Security.Cryptography.ProtectedData` with `DataProtectionScope.LocalMachine` when running as `JiassAgentService` (`DataProtectionScope.CurrentUser` in local console dev), purpose-bound SHA-256 entropy (`JIASS.Agent.DPAPI.v1:<purpose>`), atomic temp-file writes, and regex path-traversal validation (`^[A-Za-z0-9._-]{1,64}$`).
  - `apps/agent/scripts/install-service.ps1` restricts `%ProgramData%\JIASS\Agent` NTFS ACLs exclusively to `SYSTEM` and `Administrators`.
- **Safe Limits, Error Handling & Redacted Logs:** Kestrel caps request bodies at `64 KB` (`413` JSON envelope on overflow), exception middleware hides stack traces in production responses, and `LogSecretRedactor` scrubs passwords, bearer/agent tokens, secrets, and `JIASS-XXXX-...` license keys before writing rolling logs.
- **Phase 4 Emulator Process Safety & Fail-Closed Mutating Routes:**
  - `Phase4DisabledProcessAuthorizer` blocks `POST /api/agent/emulators/{id}/start`, `/shutdown`, and `/restart` (`403 AUTH_FORBIDDEN`) until Phase 5 authentication/pairing is implemented — zero weak placeholder tokens are used.
  - `EmulatorProcessManager` rejects invalid emulator IDs (`^[a-z0-9_-]{3,64}$`), UNC/relative paths, `Unknown`/`UnsupportedVersion`/`AccessDenied` targets, never executes shell strings (`UseShellExecute = false`), re-verifies canonical path + live PID identity before touching a process, refuses force-kill by default, and blocks interactive Session 0 launches explicitly (`501 session0_blocked`).
  - `SanitizePathForLog` masks `C:\Users\<username>` segments before writing emulator paths to Agent logs.
- **Phase 4 Emulator Identification, Path Integrity & Fail-Closed Process Guard:**
  - Detection adapters require canonical fully-qualified non-UNC paths (`WindowsFileSystemReader.TryNormalizeFullPath`) and weighted multi-source evidence (`confidence == "high"` required for any process action).
  - Running `HD-Player.exe` processes are matched strictly by verified executable path (never by process name alone) so unrelated or `AccessDenied` `HD-Player.exe` processes cannot be misclassified or terminated.
  - No shell interpolation (`UseShellExecute = false`), no client-supplied executable paths, and graceful `WM_CLOSE` shutdown only (no default force-kill).
  - Mutating endpoints (`POST /api/agent/emulators/{id}/start|shutdown|restart`) fail closed (`403 AUTH_FORBIDDEN`) via `Phase4DisabledProcessAuthorizer` until Phase 5 pairing/bootstrap authentication is in place.
  - Windows Session 0 isolation is enforced cleanly (`501 EMU_UNSUPPORTED_OPERATION`, `session0_blocked`) rather than pretending interactive desktop launch succeeds from Session 0.

- **Phase 5 LAN Pairing, Session Security & WebSocket Guard Implemented:**
  - **Explicit Private-Interface Binding:** Default `loopback_only` (`127.0.0.1`). Enabling LAN dynamically binds Kestrel strictly to validated RFC1918 private IPv4 addresses via `DynamicKestrelConfigProvider` (never `0.0.0.0` or public IPs); `LanNetworkService.IsIncomingConnectionAllowed` rejects public remote IPs and immediately shuts off LAN connections when disabled.
  - **Cryptographic Two-Step Pairing:** Single-use 6-digit CSPRNG code stored only as salted SHA-256 (`120s` TTL, 5-attempt lockout, IP rate limiting) + minimal QR payload (`?pair=<challengeId>`, zero tokens/codes/secrets) + explicit Host PC approval + IP/claim-cookie binding + rotated 256-bit `HttpOnly` session cookies (`AgentSessionStore` persisted via Windows DPAPI) + constant-time `X-CSRF-Token` validation.
  - **Process Control Authorization:** `Phase5SessionProcessAuthorizer` requires an authenticated Host session + valid CSRF + explicit `{ confirmed: true }` on shutdown/restart, blocks remote LAN process mutations (`403`), and preserves Session 0 restrictions (`501 session0_blocked`).
  - **Authenticated WebSocket:** Rejects unauthenticated upgrades (`401`) and foreign `Origin` (`403`), caps incoming frames (`4 KB`), rate-limits messages, and closes revoked/expired sockets with code `4001`.
  - **HTTP Transport Limitation Documented:** Plain HTTP (`http://<lan-ip>:4545`) over Private LAN lacks TLS wire encryption; narrow Private-profile Windows Firewall helper is documented in [configure-firewall.ps1](file:///d:/JiassServer/apps/agent/scripts/configure-firewall.ps1) and never applied silently.

### 4.2 Implemented Phase 6 Optimization & Backup Controls
1. **Host-Only Mutation Guard + Confirmation:** Configuration writes (`/api/agent/optimization/apply`, `/api/agent/optimization/rollback`, `/api/agent/backups`, `/api/agent/backups/{backupId}/restore`) require Host loopback authentication, valid `X-CSRF-Token`, and explicit `{ confirmed: true }`; remote LAN devices remain strictly read-only/preview-only.
2. **Running-Process Protection & Atomic Rollback:** Stopped-state check (`EMU_STOP_REQUIRED` 409) prevents running emulator processes from overwriting changes on exit; every mutation writes a SHA-256 verified backup first and rolls back automatically if post-write verification fails.
3. **Strict Path & Schema Whitelisting:** Configuration adapters only read/write verified `v5.x` `bluestacks.conf` paths inside resolved installation/data roots and whitelist allowed setting keys while preserving comments and unrelated keys.

### 4.3 Implemented Phase 7 Cloud Lease, Update Verification & Installer Controls
1. **Cloud Agent Activation & Offline `Ed25519` Lease Verification:** Device credentials (`deviceId`, `deviceSecret`, `licenseLeaseJwt`) are encrypted via Windows DPAPI (`cloud-license-state.dpapi`) and verified offline via `Ed25519` SPKI public keys ([Ed25519SignatureVerifier.cs](file:///d:/JiassServer/apps/agent/src/Jiass.Agent/Security/Ed25519SignatureVerifier.cs)).
2. **Signed Release Manifest Verification:** [AgentUpdateService.cs](file:///d:/JiassServer/apps/agent/src/Jiass.Agent/Services/AgentUpdateService.cs) enforces SemVer forward-only checks, Windows `minOsVersion`, HTTPS download URLs, detached `Ed25519` signature verification, path-safe staging, and `SHA-256` byte verification — containing zero embedded private keys and accurately reporting `authenticodeSigned: false` until OV/EV signing.
3. **Static SPA Security Headers & Route Isolation:** [Program.cs](file:///d:/JiassServer/apps/agent/src/Jiass.Agent/Program.cs) emits strict `Content-Security-Policy` headers on UI responses and constrains SPA fallback so unmatched `/api/*` and `/ws/*` paths still fail closed with JSON `404`.
4. **Payment Webhook Security:** [payment-service.ts](file:///d:/JiassServer/functions/_lib/payment-service.ts) requires HMAC-SHA256 signatures with 300s replay protection, fails closed (`503`) without `PAYMENT_WEBHOOK_SECRET`, and enforces `external_event_id UNIQUE` idempotency.
5. **WiX v5 ACLs & Session 0 Boundary:** `%ProgramData%\JIASS\Agent` and `secrets`/`backups` receive `SYSTEM` + `Administrators` NTFS ACLs (`Package.wxs`). Session 0 interactive GUI emulator launches stay disabled (`501 session0_blocked`) by design without an audited Session 0 IPC broker. See [SECURITY_AUDIT.md](file:///d:/JiassServer/docs/SECURITY_AUDIT.md).

### 4.3 LAN Transport Security Analysis (HTTP vs Local HTTPS)
- **MVP Prompt Requirement:** `http://127.0.0.1:4545` and `http://192.168.1.105:4545` over local Wi-Fi/LAN.
- **Tradeoff:** Plain HTTP avoids mobile browser self-signed certificate warnings/WebSocket `wss://` failures, while self-signed TLS prevents passive Wi-Fi eavesdropping on the same subnet.
- **v1 Safeguards (pending final confirmation in Open Questions):**
  - WiX installer scopes Windows Firewall inbound TCP `4545` strictly to **`Private` / `Domain`** network profiles (`LocalSubnet`), never `Public`.
  - Agent can automatically drop LAN binding to `127.0.0.1` whenever Windows reports an active `Public` network profile.
  - All paired sessions are revocable with one click and bound to explicit client labels.

---

## 5. Configuration Safety & Signed Update Integrity

- **Capability & Range Guards:** Every adapter validates allowed ranges (`CPU`, `RAM`, `FPS`, `Resolution`) and refuses unsupported keys.
- **Atomic Backup Before Write:** Snapshot original config + SHA-256 hash -> write `.tmp` -> flush -> atomic `File.Replace` -> record in `config_backups`.
- **Signed Agent Releases:** Production binaries signed with Windows Authenticode + detached **Ed25519** signature + **SHA-256** checksum verified by the Agent updater prior to applying updates.

---

## 6. Open Security Questions

1. **LAN HTTP vs Local TLS Preference:** Confirm accepting HTTP on `Private` LAN subnets (with `LocalSubnet` firewall scoping + `Public` Wi-Fi auto-disable + pairing sessions) vs mandatory local self-signed HTTPS.
2. **Email Verification Enforcement Policy:** Should unverified users be blocked from purchasing/activating licenses immediately upon registration until `email_verified = 1`, or allowed limited dashboard access? (Recommended: require verification before license purchase/claim/activation).
3. **Host PC Bootstrap UX:** Confirm whether `127.0.0.1:4545` authenticates on first use via a Host Setup PIN/Tray companion or License Key unlock.
4. **Code Signing Provider:** Confirm Authenticode code signing certificate source for Phase 7 release.
