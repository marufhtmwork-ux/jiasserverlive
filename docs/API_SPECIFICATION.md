# JIASS Emulator Optimizer — API Specification

## 1. API Surfaces & Protocols

JIASS Emulator Optimizer exposes three strictly separated API surfaces:

| Surface | Base URL | Transport | Primary Consumers |
| --- | --- | --- | --- |
| **1. Cloud Backend API (Cloudflare Pages Functions)** | `https://jiasserver.pages.dev/api` | HTTPS REST (JSON) | SaaS Website (`apps/web`), Windows Agent (`apps/agent`), Payment Webhooks |
| **2. Local Agent REST API** | `http://<127.0.0.1\|lan-ip>:4545/api/v1` | HTTP(S) REST (JSON) | Local Browser Control Panel (`apps/local-dashboard`) on Host PC, LAN Laptop, LAN Mobile |
| **3. Local Agent WebSocket** | `ws://<127.0.0.1\|lan-ip>:4545/ws/v1/telemetry` | WebSocket (JSON frames) | Local Browser Control Panel real-time monitoring & state push |

**Strict Architecture Rule:**
- The public website (`apps/web`) communicates ONLY with Cloudflare Pages Functions (`/api/*`).
- Pages Functions communicate with Cloudflare D1 exclusively via server-side `env.DB` bindings and prepared statements.
- The Windows Agent communicates with Cloud Pages Functions via authenticated HTTPS APIs (`/api/agent/*`, `/api/releases/*`).
- The Local Emulator Dashboard communicates directly with the Windows Agent over the authorized LAN connection (`:4545`).

---

## 2. Standard Conventions

### 2.1 Response Envelope
All Cloud Pages Functions endpoints and Local Agent REST endpoints return a uniform JSON envelope:

```json
{
  "ok": true,
  "data": {},
  "error": null,
  "requestId": "req_01J...",
  "timestamp": "2026-12-03T06:00:00Z"
}
```

Error response (`ok: false`):
```json
{
  "ok": false,
  "data": null,
  "error": {
    "code": "LIC_DEVICE_LIMIT_REACHED",
    "message": "Maximum bound devices (2) reached for this license.",
    "details": { "maxDevices": 2, "activeDevices": 2 }
  },
  "requestId": "req_01J...",
  "timestamp": "2026-12-03T06:00:00Z"
}
```

### 2.2 Canonical Error Codes
- `AUTH_UNAUTHORIZED`, `AUTH_FORBIDDEN`, `AUTH_EMAIL_UNVERIFIED`, `AUTH_INVALID_CREDENTIALS`, `AUTH_CSRF_BLOCKED`, `AUTH_INVALID_HOST`, `AUTH_TOKEN_EXPIRED`
- `LIC_NOT_FOUND`, `LIC_EXPIRED`, `LIC_REVOKED`, `LIC_SUSPENDED`, `LIC_DEVICE_LIMIT_REACHED`, `LIC_LEASE_EXPIRED`
- `DEV_NOT_FOUND`, `DEV_MISMATCH`
- `PAIR_CODE_INVALID`, `PAIR_CODE_EXPIRED`, `PAIR_LOCKED_OUT`
- `EMU_NOT_FOUND`, `EMU_INSTANCE_NOT_FOUND`, `EMU_ALREADY_RUNNING`, `EMU_STOP_REQUIRED`, `EMU_OPERATION_FAILED`
- `OPT_UNSUPPORTED_SETTING`, `OPT_OUT_OF_RANGE`, `OPT_BACKUP_FAILED`, `OPT_ROLLBACK_TRIGGERED`
- `VALIDATION_ERROR`, `RATE_LIMITED`, `INTERNAL_ERROR`

---

## 3. Surface 1: Cloudflare Pages Functions API (`/api/*`)

### 3.1 Authentication & Session Endpoints (`HttpOnly` Cookie + CSRF + Rate Limiting)

| Method & Path | Auth | Rate Limited | Purpose & Key Details |
| --- | --- | --- | --- |
| `GET /api/health` | Public | No | Verifies Cloudflare D1 connectivity (`SELECT 1`) and runtime environment name. |
| `POST /api/auth/register` | Public | Yes | Validate email/password/name, PBKDF2-HMAC-SHA512 (210k) + pepper hash, insert `users` (`role='customer'`, `email_verified=0`), create `auth_tokens` (`email_verify`), dispatch email via configured adapter, log `audit_logs`. |
| `POST /api/auth/login` | Public | Yes | Verify password, check `account_status='active'` & `email_verified=1`, create `sessions` row, set `HttpOnly; SameSite=Lax` (`Secure` on HTTPS) cookie, return safe user profile + `csrfToken`. |
| `POST /api/auth/logout` | Session + CSRF | No | Revoke current `sessions` row (`revoked_at`) and clear session cookie. |
| `GET /api/auth/me` | Session | No | Returns authenticated user summary (`id`, `email`, `fullName`, `role`, `emailVerified`), `csrfToken`, and `expiresAt`. Never returns hashes/secrets. |
| `POST /api/auth/verify-email` | Public | Yes | Validate single-use `email_verify` token against `auth_tokens`, set `users.email_verified = 1`. |
| `POST /api/auth/resend-verification` | Public | Yes | Generic `200 OK` anti-enumeration; issues fresh `email_verify` token while invalidating prior unused verification tokens. |
| `POST /api/auth/forgot-password` | Public | Yes | Generic `200 OK` anti-enumeration; if active user exists, stores hashed `password_reset` token (30m TTL) and dispatches email. |
| `POST /api/auth/reset-password` | Public | Yes | Verifies single-use `password_reset` token, updates PBKDF2 hash/salt, revokes ALL active `sessions` for that user, logs `audit_logs`. |

### 3.2 Customer Portal, License & Agent Cloud Endpoints

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/plans` | Public | Catalog of active `plans`. |
| `GET /api/customer/overview` | Session | Returns user's profile, `subscriptions`, `licenses` (safe view), bound `devices`, and latest published release. |
| `PATCH /api/customer/profile` | Session + CSRF | Update customer `fullName`. |
| `POST /api/customer/password` | Session + CSRF | Verify current password, update PBKDF2 hash, and revoke all OTHER sessions in D1. |
| `GET /api/customer/sessions` | Session | List active non-revoked sessions for current user. |
| `DELETE /api/customer/sessions/:id` | Session + CSRF | Revoke another browser session owned by current user. |
| `GET /api/customer/licenses` | Session | List licenses owned by current user. |
| `POST /api/customer/licenses/claim` | Verified Session + CSRF | Atomically claim an unassigned admin-generated license key to `user_id`. |
| `GET /api/customer/devices` | Session | List Windows PCs bound to current user. |
| `POST /api/customer/devices/:id/revoke` | Session + CSRF | Revoke own bound device (`user_id` enforced), record `activations` + `audit_logs`. |
| `GET /api/customer/releases` | Session | List published Windows Agent release manifests. |
| `GET/POST /api/customer/support/tickets` | Session (+CSRF on POST) | List or create customer `support_tickets` + initial message. |
| `POST /api/licenses/validate` | Public (Rate-Limited) | Validate license key status, expiration, active/max device counts, and optional fingerprint binding. |
| `POST /api/licenses/activate` | Verified Session + CSRF | Authenticated customer license activation & device binding. |
| `POST /api/agent/activate` | License Key + Fingerprint (Rate-Limited) | Windows Agent binding endpoint: atomically enforces `max_devices`, prevents duplicate bindings, returns `{ deviceId, deviceSecret, licenseLeaseJwt }`. |
| `POST /api/agent/heartbeat` | `Authorization: Agent <deviceId>:<deviceSecret>` | Verifies hashed device secret; updates `last_seen_at`; returns refreshed Ed25519 `licenseLeaseJwt`, revocation/expiry state, and latest release. |
| `POST /api/agent/deactivate` | `Authorization: Agent <deviceId>:<deviceSecret>` | Cleanly deactivates bound device and logs `activations` + `audit_logs`. |
| `GET /api/releases/latest?channel=stable` | Public | Returns latest published Agent release manifest for `stable` or `beta`. |

*(Pending Phase 2+ Integrations: `POST /api/billing/checkout` and `POST /api/webhooks/payment` await payment provider selection.)*

### 3.3 Admin Endpoints (`role = 'admin'` Verified Server-Side + CSRF on Mutations)

| Method & Path | Purpose |
| --- | --- |
| `GET /api/admin/overview` | Platform KPIs (`users`, `licenses`, `devices`, `payments`, `support_tickets`) and recent `audit_logs`. |
| `GET /api/admin/users` / `PATCH /api/admin/users/:id` | List/search users; suspend/reactivate accounts (suspending revokes active `sessions`). |
| `GET/POST /api/admin/plans` / `PATCH /api/admin/plans/:id` | List, create, and update subscription `plans`. |
| `GET /api/admin/licenses` / `POST /api/admin/licenses/generate` / `PATCH /api/admin/licenses/:id` | List/filter licenses, generate 1..50 cryptographically random keys (returned plaintext once), activate/suspend/revoke, adjust `maxDevices` / `expiresAt`. |
| `GET /api/admin/devices` / `POST /api/admin/devices/:id/revoke` | Monitor registered devices and force-revoke a device. |
| `GET /api/admin/activations` | Inspect `activations` history across licenses and devices. |
| `GET /api/admin/payments` | List/filter payment transaction records (`payments`). |
| `GET/POST /api/admin/releases` / `PATCH /api/admin/releases/:id` | Manage published Windows Agent release metadata (`agent_releases`). |
| `GET /api/admin/audit-logs` | Filterable security & operational audit feed. |
| `GET /api/admin/support` / `POST /api/admin/support/:id` | View ticket threads, post admin replies, and update ticket status. |

---

## 4. Surface 2: Local Windows Agent REST API

### 4.0 Phase 3 Implemented Foundation (`http://127.0.0.1:4545/api/agent/*`, Protocol `1.0.0`)

In Phase 3, the Agent binds strictly to **loopback `127.0.0.1`** (default port `4545`), validates `Host` and `Origin`/`Sec-Fetch-Site` headers, limits request bodies to `64 KB`, rejects unexpected query parameters (`400 VALIDATION_ERROR`), returns uniform `ApiEnvelope<T>` JSON for `404`/`405`/`500`, and exposes read-only diagnostic endpoints only:

| Method & Path | Auth / Scope | Purpose & Returned Fields |
| --- | --- | --- |
| `GET /api/agent/health` | Loopback + Host/Origin | Returns `200 OK` (or `503` if stopping) with `status`, `ready`, `serviceName`, `displayName`, `agentVersion`, `protocolVersion`, `isWindowsService`, and subsystem checks (`kestrel`, `configuration`, `dpapi`, `logging`). |
| `GET /api/agent/status` | Loopback + Host/Origin | Returns `state`, `serviceName`, `displayName`, `processId`, `sessionId`, `isWindowsService`, `startedAt`, `uptimeSeconds`, `bindAddress` (`127.0.0.1`), `port`, `lanRemoteEnabled` (`false`), `pairingEnabled` (`false`), `lastHeartbeatAt`. |
| `GET /api/agent/version` | Loopback + Host/Origin | Returns `serviceName`, `displayName`, `agentVersion`, `protocolVersion` (`1.0.0`), `minSupportedProtocolVersion`, `targetFramework` (`net10.0-windows`), `runtimeVersion`, `osPlatform`. |
| `GET /api/agent/system/info` | Loopback + Host/Origin | Returns safe read-only host metrics: `osDescription`, `osVersion`, `osArchitecture`, `processArchitecture`, `processorName`, `logicalProcessorCount`, `totalRamMb`, `availableRamMb`, `memoryLoadPercent`. |

### 4.0b Phase 4 Emulator Detection & Process Endpoints (`http://127.0.0.1:4545/api/agent/emulators*`)

All emulator routes remain bound strictly to `127.0.0.1`, enforce `Host`/`Origin`/`Sec-Fetch-Site` validation, validate emulator IDs (`^[a-z0-9_-]{3,64}$`), and never accept executable paths or shell commands from callers:

| Method & Path | Auth / Status in Phase 4 | Purpose & Behavior |
| --- | --- | --- |
| `GET /api/agent/emulators` | Loopback + Host/Origin | Returns `EmulatorCatalogDto` (`emulators[]`, `unmatchedProcesses[]`, `cacheHit`, `partialFailures`, `lastDetectedAt`) using cached installation detection + live `HD-Player.exe` inspection. |
| `POST /api/agent/emulators/refresh` | Loopback + Host/Origin | Cooldown-protected manual detection refresh (preserves previous valid detections on partial scan failure). |
| `GET /api/agent/emulators/{id}` | Loopback + Host/Origin | Returns normalized `DetectedEmulatorDto` (`404 EMU_NOT_FOUND` if missing). |
| `GET /api/agent/emulators/{id}/processes` | Loopback + Host/Origin | Returns matched running `HD-Player.exe` process list for `{id}` (`404 EMU_NOT_FOUND` if missing). |
| `POST /api/agent/emulators/{id}/start` | **Locked (`403 AUTH_FORBIDDEN`)** | Disabled over HTTP until Phase 5 authentication is implemented; underlying manager blocks Session 0 interactive launches (`501 EMU_UNSUPPORTED_OPERATION`) and never accepts caller paths. |
| `POST /api/agent/emulators/{id}/shutdown` | **Locked (`403 AUTH_FORBIDDEN`)** | Disabled over HTTP until Phase 5 authentication is implemented; underlying manager validates PID + executable identity and uses graceful `WM_CLOSE` first (`501` in Session 0). |
| `POST /api/agent/emulators/{id}/restart` | **Host Session + CSRF + Confirmed** | Executes ONLY from authenticated Host session with `{ confirmed: true }`; remote LAN calls blocked (`403`); Session 0 remains `501`. |

### 4.0c Phase 5 Networking, Pairing, Session & Live Telemetry APIs

| Method & Path | Auth / Scope | Purpose |
| --- | --- | --- |
| `GET /api/agent/auth/session` | Public (safe state) | Returns active session summary (`authenticated`, `clientType`, `csrfToken` when authenticated, `lanEnabled`). |
| `POST /api/agent/auth/host-session` | Loopback `127.0.0.1` ONLY | Issues `host` `HttpOnly` session cookie + `csrfToken` on the local Windows PC (`403` from remote LAN). |
| `POST /api/agent/auth/logout` | Session + CSRF | Revokes current session and clears cookie. |
| `GET /api/agent/network/addresses` | Authenticated Host/LAN | Returns `NetworkStatusDto` (`lanEnabled`, `bindMode`, `boundAddresses[]`, classified NICs excluding loopback/APIPA/virtual/public). |
| `POST /api/agent/network/lan` | Host Session + CSRF | Explicitly toggles LAN mode (`{ enabled }`), rebinding Kestrel to private IPv4 interfaces or falling back to `127.0.0.1` only. |
| `POST /api/agent/pairing/codes` | Host Session + CSRF | Generates single-use CSPRNG 6-digit pairing code (`120s` TTL) + minimal QR payload (`?pair=<challengeId>`, zero secrets). |
| `DELETE /api/agent/pairing/codes/{challengeId}` | Host Session + CSRF | Cancels active pairing challenge. |
| `GET /api/agent/pairing/approvals` | Host Session | Lists pending LAN device approval requests. |
| `POST /api/agent/pairing/approvals/{id}/approve\|reject` | Host Session + CSRF | Host PC user explicitly approves or rejects the requesting device. |
| `POST /api/agent/pairing/request` | LAN/Loopback (Rate-Limited) | Submits 6-digit code + device label -> single-use verifies challenge and sets `HttpOnly` `jiass_pair_claim` awaiting Host approval. |
| `POST /api/agent/pairing/complete` | `jiass_pair_claim` Cookie | Completes approved pairing atomically and issues rotated `HttpOnly` `jiass_agent_session` + `csrfToken`. |
| `GET /api/agent/devices` | Authenticated Host/LAN | Lists active paired sessions. |
| `DELETE /api/agent/devices/{clientId}` | Host Session + CSRF | Immediately revokes a paired phone/laptop session and closes its WebSocket (`4001`). |
| `GET /api/agent/telemetry/snapshot` | Authenticated Host/LAN | Immediate `TelemetrySnapshotPayloadDto` (status, live CPU/RAM, emulators, network). |
| `WS /ws/v1/telemetry` | Authenticated Session + Origin | Authenticated WebSocket streaming `telemetry.snapshot`, `pairing.approval_requested`, `network.status_changed`, and `pong`; enforces `4 KB` incoming limit & closes on revocation (`4001`). |
| `GET /api/agent/emulators/{id}/configuration` | Authenticated Host/LAN | Returns current parsed emulator instance configuration (`EmulatorConfigurationDocumentDto`) and supported setting descriptors. |
| `GET /api/agent/optimization/profiles` | Authenticated Host/LAN | Lists hardware-adaptive gaming profiles (`performance`, `balanced`, `low_resource`, `custom`). |
| `POST /api/agent/optimization/preview` | Authenticated Host/LAN | Computes diff preview, validation warnings/errors, and hardware recommendations without modifying files. |
| `POST /api/agent/optimization/apply` | Host-Only + CSRF + `{ confirmed: true }` | Stops check (`EMU_STOP_REQUIRED`), writes SHA-256 pre-change backup, applies settings atomically, verifies readback, or rolls back automatically. |
| `POST /api/agent/optimization/rollback` | Host-Only + CSRF + `{ confirmed: true }` | Restores the most recent pre-optimization backup for the target emulator. |
| `GET /api/agent/optimization/status` | Authenticated Host/LAN | Returns live system readiness telemetry, bottleneck recommendations, and recent optimization history (`SystemOptimizationStatusDto`). |
| `GET /api/agent/backups` | Authenticated Host/LAN | Lists stored SHA-256 configuration backups (`ConfigurationBackupDto[]`). |
| `POST /api/agent/backups` | Host-Only + CSRF + `{ confirmed: true }` | Creates a manual SHA-256 verified backup of an emulator configuration. |
| `POST /api/agent/backups/{backupId}/restore` | Host-Only + CSRF + `{ confirmed: true }` | Verifies SHA-256 checksum & product/version compatibility, snapshots safety pre-restore backup, and restores configuration. |
| `DELETE /api/agent/backups/{backupId}` | Host-Only + CSRF | Deletes an obsolete manual/pre-optimization backup record. |
| `GET /api/agent/license/status` | Authenticated Host/LAN | Returns DPAPI device activation state & offline `Ed25519` lease verification status (`AgentLicenseStatusDto`). |
| `POST /api/agent/license/activate` | Host-Only + CSRF + `{ confirmed: true }` | Activates license key with `https://jiasserver.pages.dev/api/agent/activate` and stores device credentials in DPAPI. |
| `POST /api/agent/license/sync` | Host-Only + CSRF + `{ confirmed: true }` | Refreshes cloud heartbeat lease or verifies cached `Ed25519` `licenseLeaseJwt` offline. |
| `POST /api/agent/license/deactivate` | Host-Only + CSRF + `{ confirmed: true }` | Calls cloud `/api/agent/deactivate` and clears local DPAPI device state. |
| `GET /api/agent/updates/status` | Authenticated Host/LAN | Returns current version, manifest signature/hash/compatibility status, rollback readiness, and `authenticodeSigned` flag. |
| `POST /api/agent/updates/check` | Host-Only + CSRF | Fetches `/api/releases/latest` and validates SemVer anti-downgrade, `minOsVersion`, HTTPS URL, and `Ed25519` signature. |
| `POST /api/agent/updates/verify-manifest` | Host-Only + CSRF | Explicitly evaluates a release manifest payload (`AgentUpdateManifestDto`). |
| `POST /api/webhooks/payment` | Cloudflare Pages Function (`X-Payment-Signature`) | Verifies HMAC-SHA256 webhook signature (300s replay tolerance; fails closed `503` without `PAYMENT_WEBHOOK_SECRET`), enforces `external_event_id` idempotency, and issues at most one subscription/license. |

### 4.1 Phase 4 Implemented Emulator Detection & Safe Process API (`http://127.0.0.1:4545/api/agent/emulators*`)

- Remains strictly loopback-bound (`127.0.0.1:4545`), validates `id` against `^[a-z0-9_-]{3,64}$`, rejects unexpected query parameters, and never accepts client-supplied executable paths or shell commands.
- Normalized error codes added in `packages/contracts`: `EMU_UNSUPPORTED_OPERATION`, `EMU_ACCESS_DENIED` (alongside `EMU_NOT_FOUND`, `EMU_OPERATION_FAILED`, `AUTH_FORBIDDEN`).

| Method & Path | Auth / Gate | Purpose & Behavior |
| --- | --- | --- |
| `GET /api/agent/emulators` | Loopback + Host/Origin | Returns cached `EmulatorCatalogDto` (`emulators`, `unmatchedProcesses`, `cacheHit`, `partialFailures`, `lastDetectedAt`) enriched with live `HD-Player.exe` process association. |
| `POST /api/agent/emulators/refresh` | Loopback + Host/Origin | Triggers cooldown-protected manual detection refresh; preserves prior valid detections on partial scan failure. |
| `GET /api/agent/emulators/{id}` | Loopback + Host/Origin | Returns normalized `DetectedEmulatorDto` (evidence, confidence, capabilities, matched PIDs) or `404 EMU_NOT_FOUND`. |
| `GET /api/agent/emulators/{id}/processes` | Loopback + Host/Origin | Returns `EmulatorProcessDto[]` associated by canonical executable path to emulator `{id}`. |
| `POST /api/agent/emulators/{id}/start` | Fail-Closed (`403` until Phase 5 Auth) | Disabled in Phase 4 (`Phase4DisabledProcessAuthorizer`). When authorized in interactive mode, validates canonical path & Session 0 isolation (`501 session0_blocked` if Session 0). |
| `POST /api/agent/emulators/{id}/shutdown` | Fail-Closed (`403` until Phase 5 Auth) | Disabled in Phase 4 (`Phase4DisabledProcessAuthorizer`). Performs graceful `WM_CLOSE` + wait ONLY (no default force-kill) and verifies PID path identity before signaling. |
| `POST /api/agent/emulators/{id}/restart` | Fail-Closed (`403` until Phase 5 Auth) | Disabled in Phase 4 (`Phase4DisabledProcessAuthorizer`). Aborts safely if graceful shutdown does not succeed or if running in Windows Session 0. |

---

### 4.2 Planned Phase 5–6 LAN Control Surface (`:4545/api/v1`)

*(Target scope for Phases 5–6; not exposed in Phase 4).* All `/api/v1/*` endpoints will enforce strict `Host` validation, `Origin`/CSRF checks on state-changing requests, and authenticated Local/LAN Client Sessions (except `/health`, `/auth/bootstrap`, and `/pairing/redeem`).

### 4.1 System, Discovery & Health

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/v1/health` | Public (minimal non-sensitive info) | Returns `{ status: "ok", serviceVersion, isLicensed, requiresBootstrap }`. Does NOT expose hardware specs or emulator paths pre-auth. |
| `GET /api/v1/network/info` | Authenticated Client | Dynamically detected LAN IPv4 interfaces (`interfaceName`, `ipAddress`, `lanUrl`, `isPrimary`), port `4545`, and connection status. |
| `GET /api/v1/telemetry/snapshot` | Authenticated Client | Current CPU %, RAM used/total, GPU %, GPU VRAM, and per-instance `HD-Player.exe` resource stats. |

### 4.2 Local Auth & LAN Device Pairing

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `POST /api/v1/auth/bootstrap` | Loopback (`127.0.0.1`) + Host PIN / License Proof | Authenticates the local PC browser session cleanly without trusting raw unauthenticated localhost. |
| `POST /api/v1/auth/logout` | Authenticated Client | Invalidates current local/LAN client session. |
| `POST /api/v1/pairing/sessions` | Authenticated Host / Client | Generates 6-digit one-time pairing code + QR payload (`{ code, expiresAt, lanUrls[] }`, 120s TTL). |
| `POST /api/v1/pairing/redeem` | Unauthenticated LAN Client (Rate-Limited) | Redeems 6-digit code (`{ code, deviceLabel, clientType }`) -> returns paired session cookie/token + `clientId`. |
| `GET /api/v1/pairing/clients` | Authenticated Client | Lists paired LAN browsers (`clientId`, `deviceLabel`, `clientType`, `lastSeenAt`, `lastIp`). |
| `DELETE /api/v1/pairing/clients/:clientId` | Authenticated Client | Immediately revokes a paired phone or laptop (closes active WebSocket & invalidates token). |

### 4.3 License & Agent Updates (Local Proxy)

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/v1/license/status` | Authenticated Client | Returns local license status (`active | expired | revoked | unlicensed`), `maskedKey`, `planName`, `expiresAt`, `leaseExpiresAt`, `deviceId`. |
| `POST /api/v1/license/activate` | Authenticated Host Client | Calls `https://jiasserver.pages.dev/api/agent/activate` (`{ licenseKey }`). |
| `POST /api/v1/license/refresh` | Authenticated Client | Calls `https://jiasserver.pages.dev/api/agent/heartbeat` immediately. |
| `GET /api/v1/agent/updates` | Authenticated Client | Queries `https://jiasserver.pages.dev/api/releases/latest` and checks local signature verification readiness. |

### 4.4 Emulator Detection & Lifecycle Management

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/v1/emulators` | Authenticated Client | Lists detected installations (`bluestacks`, `msi`) with install path, version, adapter capabilities, and instances. |
| `GET /api/v1/emulators/:adapterId/instances` | Authenticated Client | Lists configured instances (`instanceId`, `displayName`, `status`, `pid`, `androidVersion`, `currentSettings`). |
| `POST /api/v1/emulators/:adapterId/instances/:instanceId/start` | Authenticated Client + Active License | Starts the instance inside the active interactive Windows user session. |
| `POST /api/v1/emulators/:adapterId/instances/:instanceId/stop` | Authenticated Client + Active License | Gracefully shuts down (or safely terminates if unresponsive) the matching `HD-Player.exe` instance only. |
| `POST /api/v1/emulators/:adapterId/instances/:instanceId/restart` | Authenticated Client + Active License | Stops the specific instance, waits for clean exit, and restarts it in the active user session. |

### 4.5 Optimization, Configuration & Backups

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/v1/optimizations/profiles` | Authenticated Client | Returns built-in safe optimization profiles + capability matrix per emulator. |
| `POST /api/v1/optimizations/preview` | Authenticated Client | Computes exact key-by-key setting diff without writing to disk. |
| `POST /api/v1/optimizations/apply` | Authenticated Client + Active License | Creates mandatory backup -> validates -> applies profile or custom safe config (`{ adapterId, instanceId, profileId | settings, allowRestart }`). |
| `GET /api/v1/backups` | Authenticated Client | Lists configuration backups with SHA-256 checksum, timestamp, and target instance. |
| `POST /api/v1/backups` | Authenticated Client + Active License | Creates on-demand manual backup snapshot for an instance. |
| `POST /api/v1/backups/:backupId/restore` | Authenticated Client + Active License | Verifies backup checksum, stops instance if required, restores exact config files, and logs local audit event. |
| `GET /api/v1/audit-logs` | Authenticated Client | Returns recent local Agent operations. |

---

## 5. Surface 3: Local Agent WebSocket Protocol (`/ws/v1/telemetry`)

### 5.1 Handshake & Authentication
- Client connects with authenticated session cookie (or short-lived WS ticket via `POST /api/v1/auth/ws-ticket` so bearer secrets never appear in URL query logs).
- Origin header validated against allowed local host/LAN origins.
- On client revocation (`DELETE /api/v1/pairing/clients/:id`) or license revocation, the Agent closes the socket with WebSocket close code `4001`.

### 5.2 Server-to-Client Messages (JSON)

1. **`telemetry.tick`** (emitted ~1000ms while >=1 authenticated client is subscribed):
```json
{
  "type": "telemetry.tick",
  "timestamp": "2026-12-03T06:00:01Z",
  "data": {
    "host": {
      "cpuPercent": 34.2,
      "ramUsedMb": 12480,
      "ramTotalMb": 32768,
      "gpuPercent": 41.0,
      "gpuVramUsedMb": 3120,
      "gpuVramTotalMb": 8192
    },
    "instances": [
      {
        "adapterId": "bluestacks",
        "instanceId": "Pie64",
        "status": "running",
        "pid": 14820,
        "cpuPercent": 18.5,
        "ramMb": 2840,
        "uptimeSeconds": 1942
      }
    ]
  }
}
```
2. **`emulator.state_changed`** — Immediate push when an instance starts, stops, restarts, or crashes.
3. **`license.status_changed`** — Push when heartbeat updates license status, expiration, or revocation.
4. **`pairing.client_updated`** — Push when a LAN device is paired or revoked.

### 5.3 Client-to-Server Messages
- `ping` -> `pong` keepalive (15s interval).
- Control mutations use REST endpoints (`POST /api/v1/...`) for HTTP status codes, CSRF/Origin enforcement, validation, and request correlation IDs.

---

## 6. Shared Contract Strategy (`packages/contracts`)

All request/response DTOs, Zod validation schemas, error codes, and WebSocket message contracts live in `packages/contracts`, imported by `apps/web`, `functions/`, and `apps/local-dashboard`, and kept aligned with C# `System.Text.Json` records in `apps/agent`.

---

## 7. Open API Questions

1. **WebSocket Auth Ticket vs Cookie on LAN:** Confirm whether `POST /api/v1/auth/ws-ticket` should be standard alongside `HttpOnly` cookies for cross-device LAN WebSocket stability on iOS Safari / Android Chrome.
2. **Telemetry Sampling Rate:** Confirm default 1-second cadence and optional mobile battery-saver throttling (2s–5s).
