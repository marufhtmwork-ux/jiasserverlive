# JIASS Emulator Optimizer — Development Roadmap

## 1. Phase-by-Phase Execution Plan

Development strictly follows **8 sequential phases**. No phase may skip ahead or claim completion using mocked/placeholder functionality.

### Phase 0: Project Understanding and Architecture Preparation (Current)
- **Scope:** Inspect workspace, define Cloudflare-native cloud architecture, Cloudflare D1 SQLite schema, Cloudflare Pages Functions + Local Agent API specs, security architecture, monorepo layout, risk matrix, and progress tracker.
- **Deliverables:** Monorepo folder skeleton (`apps/`, `functions/`, `db/`, `packages/`, `installer/`, `scripts/`, `docs/`) + 7 `docs/*.md` files.
- **Gate:** User reviews updated Cloudflare architecture & open questions and approves start of Phase 1.

### Phase 1: Frontend UI Development (Completed)
- **Scope:**
  - `packages/design-tokens`: Shared dark gaming palette (`#090D18`, `#111827`, `#7C3AED`, `#06B6D4`, `#22C55E`, `#F59E0B`, `#253047`), `Inter` typography, Tailwind preset.
  - `packages/contracts`: Shared TypeScript DTO interfaces & typed client ports (`ICloudAuthClient`, `ICustomerPortalClient`, `IAdminPortalClient`, `ILocalAgentClient`).
  - `apps/web`: Next.js 15 (`output: 'export'`) + TypeScript + Tailwind CSS responsive pages:
    - Marketing Landing Page (`/`) & Pricing Page (`/pricing`)
    - Auth UI (`/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/verify-email`)
    - Customer Dashboard UI (`/dashboard`, `/dashboard/licenses`, `/dashboard/devices`, `/dashboard/download`, `/dashboard/settings`)
    - Admin Dashboard UI (`/admin`, `/admin/customers`, `/admin/licenses`, `/admin/plans`, `/admin/devices`, `/admin/releases`, `/admin/payments`, `/admin/audit-logs`, `/admin/support`, `/admin/settings`)
  - `apps/local-dashboard`: React 19 + Vite 6 + TypeScript + Tailwind CSS + Recharts 3 responsive desktop/laptop/tablet/mobile UI (`Overview`, `Emulator Manager`, `Performance Optimizer`, `Gaming Profiles`, `System Monitor`, `Configuration`, `Device Management`, `License Information`, `Settings`).
- **Verification:** `pnpm -r typecheck`, `pnpm -r lint`, `next build` (`25` static routes exported to `apps/web/out`), and `vite build` (`apps/local-dashboard/dist`) passed with zero errors. *(Note: UI relies strictly on clearly labeled `DEMO DATA` local state until Phases 2–6 wire live backends).*

### Phase 2: Backend and Database (Cloudflare D1 + Pages Functions — Completed)
- **Scope:**
  - Configured `wrangler.toml` with isolated `local`, `preview`, and `production` D1 database bindings, `.dev.vars.example`, and local `wrangler` devDependency (`4.170.0`).
  - `db/migrations/0001_initial_schema.sql`: SQLite D1 schema with all 14 tables (`users`, `sessions`, `auth_tokens`, `rate_limits`, `plans`, `subscriptions`, `payments`, `licenses`, `devices`, `activations`, `agent_releases`, `audit_logs`, `support_tickets`, `support_messages`), explicit FKs, constraints, and 20 indexes; plus `db/seeds/0001_dev_seed.sql` and `scripts/bootstrap-admin.mjs`.
  - `functions/api/`: Cloudflare Pages Functions using `env.DB` prepared SQL statements and atomic conditional D1 inserts:
    - Custom Auth (Register, OWASP PBKDF2-HMAC-SHA512 210k + HMAC pepper, Login, `HttpOnly`/`SameSite=Lax` sessions, Logout, Email Verification, Forgot/Reset Password, Rate Limiting, CSRF/Origin checks, RBAC).
    - Customer Portal APIs, Admin APIs, License Validation/Claim/Activation/Heartbeat/Revocation APIs + Ed25519 License Lease signing.
  - Connected `apps/web` to real `/api/*` endpoints (Auth, Customer Portal, Admin Portal, Plans catalog).
- **Verification:** Local `wrangler d1 migrations apply jiass-db-local --local` & seed verified, `13/13` Vitest tests passing (real Miniflare `workerd` D1 integration + PBKDF2 benchmark + frontend API client tests), `pnpm typecheck`, `pnpm lint`, `next build`, and `vite build` passing. *(Pending: outbound email provider API key & payment gateway checkout/webhook provider selection; Windows Agent remains Phase 3).*

### Phase 3: Windows Agent Development (Foundation Completed)
- **Scope Implemented in Phase 3:**
  - Installed `.NET 10.0.404` SDK and pinned via root `global.json` targeting `net10.0-windows`.
  - `apps/agent/src/Jiass.Agent`: C# `.NET 10 LTS` Worker Service (`JiassAgentService` / `JIASS Emulator Optimizer Agent`) + ASP.NET Core Minimal API bound strictly to `127.0.0.1:4545` (non-loopback addresses rejected at startup validation).
  - Read-only API endpoints (`/api/agent/health`, `/api/agent/status`, `/api/agent/version`, `/api/agent/system/info`) + shared versioned DTO contracts (`AGENT_PROTOCOL_VERSION = "1.0.0"`).
  - Windows DPAPI protection (`DpapiSecretProtector` + `DpapiSecretStore`), constant-time token comparison, `Host`/`Origin`/`Sec-Fetch-Site` middleware, CSRF readiness guard, safe `64 KB` request limits, and structured JSONL rolling logs (`RollingFileLoggerProvider` + `LogSecretRedactor`).
  - Transparent Windows Service installation/management scripts (`apps/agent/scripts/install-service.ps1`, `uninstall-service.ps1`, `manage-service.ps1`).
- **Verification:** `dotnet build` (`0` warnings), `dotnet test` (`23/23` xUnit tests passing covering lifecycle, loopback Kestrel binding, endpoints, invalid requests, Host/Origin, DPAPI, log retention/redaction, and config validation), plus full workspace `pnpm typecheck`/`lint`/`test`/`build`. *(Privileged SCM Windows Service install/start test requires elevated Administrator run; documented separately).*
- **Deferred to Subsequent Phases:** Emulator adapters & Session 0 GUI launcher (Phase 4), Host Bootstrap Auth, LAN IP discovery, pairing OTP/WS telemetry & SPA hosting (Phase 5), Cloud agent activation sync (integration step), and WiX MSI installer (Phase 7).

### Phase 4: Emulator Integration (Detection & Safe Process Management Completed)
- **Scope Implemented in Phase 4:**
  - Verified real local `MSI App Player Engine` (`5.12.120.6303`, `FileDescription = MSI App Player`, `ProductName = BlueStacks`, `CompanyName = BlueStack Systems`, Authenticode `Now.gg, INC`) to ensure accurate multi-evidence disambiguation vs `BlueStacks`.
  - Built platform abstractions (`IRegistryReader`, `IFileSystemReader`, `IExecutableMetadataReader` with `crypt32.dll` Authenticode lookup, `IProcessInspector` with `QueryFullProcessImageName` fallback + handle disposal, `IProcessController`).
  - Implemented separate `BlueStacksDetectionAdapter` and `MsiAppPlayerDetectionAdapter`, confidence/evidence scoring (`Detected`, `Running`, `Stopped`, `UnsupportedVersion`, `Unknown`, `AccessDenied`), strict canonical path matching of `HD-Player.exe`, `EmulatorDetectionCacheService` (TTL, manual cooldown, partial failure preservation), and `EmulatorProcessManager` (fail-closed in Phase 4 pending Phase 5 auth + Session 0 interactive restriction reporting + graceful shutdown without force-kill).
- **Verification:** `dotnet build -c Release`, `dotnet test -c Release` (`34/34` passing with mocked registry/FS/process suites + real host `/api/agent/emulators` smoke test), and full workspace `pnpm` checks.
- **Deferred to Subsequent Phases:** Authenticated per-user Session 0 launcher helper + LAN pairing/WS telemetry (Phase 5), safe optimization/backup engine (Phase 6), and WiX installer (Phase 7).

### Phase 5: LAN Control and Live Monitoring (Completed)
- **Scope Implemented in Phase 5:**
  - Dynamic LAN IPv4 discovery (`WindowsNetworkInterfaceProvider` + `LanAddressClassifier` excluding loopback, APIPA, disconnected, virtual/VPN, and public interfaces).
  - Explicit loopback-only default (`127.0.0.1:4545`) with live Kestrel private-interface rebinding (`DynamicKestrelConfigProvider` + `LanNetworkService`, never `0.0.0.0`), automatic network-change revalidation, and documented opt-in Windows Firewall helper (`configure-firewall.ps1`).
  - Two-step explicit-approval pairing (`PairingManager`: CSPRNG single-use salted SHA-256 6-digit codes, minimal secret-free QR payloads, IP rate limits & 5-attempt lockout, Host PC Approve/Reject gate), DPAPI-persisted `HttpOnly` sessions + CSRF, and immediate revocation (`4001` WS close).
  - Authenticated `/ws/v1/telemetry` WebSocket streaming real `GetSystemTimes` CPU %, RAM, emulator state, and network status ONLY when clients are connected; `apps/local-dashboard` wired live with Host/LAN setup, QR pairing UI, live Recharts graphs, and explicit offline demo fallback.
- **Verification:** Comprehensive C# security suite (discovery, loopback default, dynamic rebinding, pairing lockout/expiry/single-use/approval, session revocation, WebSocket unauthenticated/Origin/size limits/revocation `4001`, process auth + CSRF) and Vitest client tests, plus full monorepo builds. *(Multi-device physical phone Wi-Fi verification documented as manual test).*

### Phase 6: Optimization Engine (Completed)
- **Scope:**
  - Capability-aware `OptimizationEngine` supporting hardware-adaptive gaming profiles (`performance`, `balanced`, `low_resource`, `custom`).
  - Adapter-specific configuration parsing/writing (`BlueStacksConfigurationAdapter`, `MsiAppPlayerConfigurationAdapter`) for verified `v5.x` `bluestacks.conf` settings (CPU, RAM, resolution, DPI, FPS, High FPS, VSync, graphics renderer/engine, ASTC).
  - Mandatory pre-change SHA-256 backup snapshot, running-process stop guard (`EMU_STOP_REQUIRED`), `SemaphoreSlim` serialization, post-write verification, and deterministic Restore & automatic rollback.
- **Verification:** `OptimizationAndBackupTests` (`bluestacks.conf` preservation, validation rules, SHA-256 tamper & incompatibility detection, rollback on failed write verification, concurrency, Host-only/CSRF/confirm HTTP guards), plus `apps/local-dashboard` live integration on Optimizer, Profiles, Configuration, and System Monitor pages.

### Phase 7: Integration, Security, Testing, and Production Release (Completed)
- **Scope:**
  - `installer/wix`: WiX Toolset v5 (`JiassInstaller.wixproj` + `Package.wxs` + `scripts/package-release.ps1`) packaging self-contained Windows Agent + bundled `wwwroot/` Local Dashboard, registering `JiassAgentService`, NTFS `ProgramData` ACLs, upgrades, and backup preservation.
  - `Ed25519` offline lease JWT & update manifest verification (`CloudLicenseService`, `AgentUpdateService`, `scripts/sign-release-manifest.mjs`), plus fail-closed idempotent payment webhook abstraction (`functions/_lib/payment-service.ts`).
  - Quality cleanup (0 ESLint warnings/errors, production demo data gated behind `import.meta.env.DEV`), security audit (`docs/SECURITY_AUDIT.md`), deployment runbook (`docs/PRODUCTION_DEPLOYMENT.md`), and acceptance checklist (`docs/RELEASE_CHECKLIST.md`).
- **Verification:** `47/47` .NET xUnit tests, `17/17` Vitest tests, `pnpm lint` (0 errors/0 warnings), `pnpm typecheck`, `pnpm build`, bundle secret/demo scan, PowerShell syntax verification, and WiX v5 `.msi` compilation (`40.89 MB`). Live elevated Windows VM / physical phone tests & Cloudflare deploy remain gated on stakeholder sign-off.

---

## 2. Cross-Phase Dependency Graph

```mermaid
flowchart LR
    P0["Phase 0: Cloudflare Architecture & Docs"] --> P1["Phase 1: Frontend UI & Contracts"]
    P1 --> P2["Phase 2: Cloudflare D1 & Pages Functions"]
    P1 --> P3["Phase 3: .NET 10 Windows Agent"]
    P2 --> P3
    P3 --> P4["Phase 4: BlueStacks & MSI Adapters"]
    P3 --> P5["Phase 5: LAN Pairing & Live WS Monitoring"]
    P4 --> P5
    P4 --> P6["Phase 6: Optimization & Backup Engine"]
    P5 --> P6
    P2 --> P7["Phase 7: WiX Installer, Security & Cloudflare Release"]
    P6 --> P7
```

---

## 3. Major Technical Risks & Compatibility Challenges

| Risk ID | Risk / Challenge | Severity | Impact | Mitigation Strategy |
| --- | --- | --- | --- | --- |
| **R-01** | **Windows Session 0 Isolation for GUI Emulators** | Critical | Launching `HD-Player.exe` directly from a Windows Service starts it in Session 0 (invisible window, broken DirectX/OpenGL rendering). | Spawn start/restart processes into the active interactive user desktop session (`WTSGetActiveConsoleSessionId` + `WTSQueryUserToken` + `CreateProcessAsUserW`). |
| **R-02** | **`.NET 10 LTS SDK` Version Pinning** | High | Target Agent runtime is `.NET 10 LTS`, while `.NET 8.0.302` was initially present locally. | Installed `.NET 10.0.404` SDK (x64) and pinned via `global.json` (`Resolved in Phase 3`). |
| **R-03** | **Workers CPU Limits on Password Hashing** | High | Cloudflare Workers runtime enforces strict CPU time limits per request and Web Crypto PBKDF2 iteration caps (100k). | Use native Web Crypto `crypto.subtle` PBKDF2-HMAC-SHA256 (100,000 iterations) rather than heavy pure-JS hashing; benchmark auth latency under `wrangler pages dev` in Phase 2. |
| **R-04** | **D1 SQLite Concurrency (`max_devices`)** | High | SQLite/D1 lacks `SELECT ... FOR UPDATE`; naive read-then-write activation checks can race past `max_devices`. | Enforce device limits inside single-transaction `env.DB.batch()` conditional SQL checks plus unique partial index `uq_devices_active_fp`. |
| **R-05** | **Shared `HD-Player.exe` Process Name** | High | BlueStacks and MSI App Player share the `HD-Player.exe` executable name. | Separate `BlueStacksAdapter` and `MsiAppPlayerAdapter` verifying full exe path, registry install keys, file signature metadata, and `--instance` args. |
| **R-06** | **Outbound Email Delivery on Cloudflare** | High | Cloudflare Pages Functions requires an external email API or Email Routing integration to deliver verification and password reset emails. | Select and integrate transactional email API (e.g., Resend/Postmark/Brevo) in Phase 2 via Cloudflare encrypted secret (`EMAIL_API_KEY`). |
| **R-07** | **LAN HTTP vs Mobile Browser HTTPS UX** | High | Plain `http://<lan-ip>:4545` lacks LAN wire encryption, while self-signed `https://` triggers mobile certificate/WebSocket errors. | Scope firewall to Private/Domain networks, auto-disable LAN binding on Public Wi-Fi, enforce pairing OTP + rate-limit lockout + revocable sessions. |
| **R-08** | **Next.js Static Export vs Pages Functions Routing** | Medium | Custom SSR `_worker.js` conflicts with native Cloudflare Pages `/functions/` discovery. | Use Next.js `output: 'export'` producing `apps/web/out` so native `functions/api/*` handles all backend logic cleanly on `https://jiasserver.pages.dev`. |
| **R-09** | **GPU Telemetry Accuracy in Session 0** | Medium | Windows PDH/DXGI GPU counters under `LocalSystem` vary by GPU vendor and hybrid graphics laptops. | Benchmark in Phase 3; report verified metrics only or mark GPU telemetry unavailable rather than guessing. |

---

## 4. Environment & Tooling Prerequisites

| Tool | Required By | Current Local Status (Verified Phase 0) | Action Needed |
| --- | --- | --- | --- |
| Node.js `v26.13.0` / `npm 11.20.0` / `pnpm 12.16.1` | Phase 1+ | Installed | Ready for Phase 1 |
| Git `2.56.1.windows.1` | All Phases | Installed | Ready |
| Cloudflare `wrangler` CLI | Phase 2+ | Installed (`4.170.0` devDependency) | Ready |
| `.NET 10 LTS SDK` | Phase 3+ | Installed (`10.0.404`, pinned in `global.json`) | Ready |
| WiX Toolset (`wix`) | Phase 7 | **Not Found in PATH** | Install WiX Toolset v4/v5 (`dotnet tool install --global wix`) before Phase 7 |
| BlueStacks & MSI App Player test installs | Phase 4+ | Not checked yet | Ensure Windows test machine has both installed for Phase 4 |

---

## 5. Mandatory End-of-Phase Checklist

At the completion of every phase (Phases 1–7), execution MUST complete all 9 steps before waiting for approval to proceed:

1. Run build checks across affected components.
2. Run relevant automated and verification tests.
3. Fix all discovered errors.
4. Update `docs/PROGRESS.md` and affected architecture/API docs.
5. Report exact completed features (zero placeholder claims).
6. Report pending work for subsequent phases.
7. List all created/modified files.
8. Provide exact instructions to test the implemented phase.
9. Pause and wait for explicit user approval to begin the next phase.
