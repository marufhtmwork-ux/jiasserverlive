# JIASS Emulator Optimizer — System Architecture

## 1. Architectural Principles

1. **Cloudflare-Native Cloud Plane:** The public website, authentication, license management, billing webhooks, and admin APIs run exclusively on **Cloudflare Pages**, **Cloudflare Pages Functions**, and **Cloudflare D1 (SQLite)**. No Supabase, Firebase, or PostgreSQL is used anywhere.
2. **Strict Frontend / Backend / Agent Boundaries:**
   - The public website (`apps/web`) communicates ONLY with **Cloudflare Pages Functions** (`/api/*`).
   - **Cloudflare Pages Functions** (`functions/api/*`) communicate with **Cloudflare D1** strictly through server-side bindings (`env.DB`) and prepared SQL statements.
   - The **Windows Agent** (`apps/agent`) communicates with the cloud backend (`https://jiasserver.pages.dev/api/agent/*`) via authenticated HTTPS APIs.
   - The **Local Emulator Dashboard** (`apps/local-dashboard`) communicates directly with the **Windows Agent** over the authorized LAN connection (`http://127.0.0.1:4545` or `http://<lan-ip>:4545`).
3. **LAN-First, Zero Cloud Relay (v1 MVP):** Remote control operates exclusively over localhost or the local Wi-Fi/LAN subnet.
4. **Transparent Windows Service:** The Agent installs visibly as `JiassAgentService` (`JIASS Emulator Optimizer Agent`), registers Private/Domain firewall rules, and supports clean uninstallation.
5. **Emulator Adapter Pattern:** BlueStacks and MSI App Player both spawn `HD-Player.exe`. All discovery, config parsing, validation, and control are encapsulated behind separate `IEmulatorAdapter` implementations.
6. **Fail-Safe Configuration Mutations:** Every optimization change runs pre-flight validation, creates a verified pre-change backup on disk, applies changes atomically, and supports deterministic rollback.

---

## 2. High-Level System Topology

```mermaid
flowchart TB
    subgraph ClientDevices["Customer Devices (Same PC or Same Wi-Fi/LAN)"]
        PCBrowser["Host PC Browser\nhttp://127.0.0.1:4545"]
        LaptopBrowser["LAN Laptop Browser\nhttp://LAN-IP:4545"]
        MobileBrowser["LAN Mobile Browser\nhttp://LAN-IP:4545"]
    end

    subgraph CloudflareCloud["Cloudflare Cloud Infrastructure (https://jiasserver.pages.dev)"]
        PagesStatic["Cloudflare Pages Static Hosting\napps/web (Next.js Static Export)"]
        PagesFuncs["Cloudflare Pages Functions\nfunctions/api/* (Workers Runtime)"]
        D1DB["Cloudflare D1 (SQLite)\nenv.DB Binding + Prepared Statements"]
        ReleaseStore["Agent Release Storage\n(Cloudflare R2 / GitHub Releases)"]
    end

    subgraph WindowsPC["Customer Windows PC"]
        subgraph AgentSvc["Windows Service: JiassAgentService (.NET 10 LTS)"]
            Kestrel["ASP.NET Core Minimal API\nREST + WebSocket + Static SPA"]
            AuthPair["LAN Pairing & Session Guard"]
            LicMgr["Signed License Lease Verifier\n(DPAPI + Ed25519)"]
            Telemetry["Hardware & Process Telemetry\n(CPU / RAM / GPU / HD-Player)"]
            OptEngine["Safe Optimization & Backup Engine"]
            subgraph Adapters["Emulator Adapters"]
                BSAdapter["BlueStacksAdapter"]
                MSIAdapter["MsiAppPlayerAdapter"]
            end
        end
        SessionLauncher["Interactive User Session Launcher\n(Session 0 -> Active Console Session)"]
        BlueStacks["BlueStacks (HD-Player.exe)"]
        MSIPlayer["MSI App Player (HD-Player.exe)"]
    end

    PCBrowser -->|LAN REST / WS| Kestrel
    LaptopBrowser -->|LAN REST / WS| Kestrel
    MobileBrowser -->|LAN REST / WS| Kestrel

    PCBrowser -->|HTTPS| PagesStatic
    LaptopBrowser -->|HTTPS| PagesStatic
    PagesStatic -->|Same-Origin fetch + HttpOnly Cookie + CSRF| PagesFuncs
    PagesFuncs -->|env.DB Prepared SQL| D1DB
    PagesFuncs -->|Signed / Download Metadata| ReleaseStore

    LicMgr -->|HTTPS /api/agent/*| PagesFuncs
    Kestrel --> AuthPair
    Kestrel --> LicMgr
    Kestrel --> Telemetry
    Kestrel --> OptEngine
    OptEngine --> Adapters
    BSAdapter -->|Start/Restart via Session| SessionLauncher
    MSIAdapter -->|Start/Restart via Session| SessionLauncher
    SessionLauncher --> BlueStacks
    SessionLauncher --> MSIPlayer
    BSAdapter -.->|Config Read/Write + Stop| BlueStacks
    MSIAdapter -.->|Config Read/Write + Stop| MSIPlayer
```

---

## 3. Component Deep-Dive

### 3.1 SaaS Website (`apps/web`)
- **Framework:** Next.js (`output: 'export'` static build), TypeScript, Tailwind CSS, `shadcn/ui`.
- **Why Next.js Static Export + Native Cloudflare Pages Functions:**
  - On Cloudflare Pages, deploying a static Next.js build (`apps/web/out`) alongside a root `functions/` directory enables Cloudflare Pages to compile and mount `/functions/api/*` natively with full D1 bindings (`env.DB`), Cloudflare encrypted secrets, and `HttpOnly` cookie auth — without a custom `_worker.js` overriding Pages Functions.
  - Dynamic detail routes use static routes with URL query parameters (e.g., `/dashboard/tickets/view?id=...`) or client routing so static export requires zero server-side Next.js runtime while every API call flows cleanly through `https://jiasserver.pages.dev/api/*`.
- **Functional Surfaces:**
  - **Public Marketing Site:** Product overview, supported emulators, pricing plans, FAQ, installer download page.
  - **Auth Flows:** Registration, email verification, login, logout, password reset request & confirmation.
  - **Customer Dashboard:** Subscriptions, licenses, bound devices, activation history, Agent installer download, support tickets.
  - **Admin Dashboard:** Role-gated (`role = 'admin'`) portal for managing `users`, `licenses`, `plans`, `devices`, `activations`, `agent_releases`, `audit_logs`, and support queue.

### 3.2 Cloud Backend (`functions/` + `db/` on Cloudflare)
- **Runtime:** Cloudflare Pages Functions (`functions/api/**/*.ts`) using Web Standards (`Request`, `Response`, `crypto.subtle`).
- **Database:** **Cloudflare D1** accessed solely via server-side `env.DB` binding using parameterized prepared statements (`env.DB.prepare(sql).bind(...args)`) and `env.DB.batch([...])` atomic transactions.
- **Environment Separation:**
  - **Local Development:** `wrangler pages dev apps/web/out` (or Vite/Next dev proxy) + local D1 SQLite emulator (`--local`) + `.dev.vars` (gitignored).
  - **Preview / Staging:** Separate D1 preview database bound under `[env.preview]` in `wrangler.toml`.
  - **Production:** Bound to `https://jiasserver.pages.dev` with production D1 database ID and encrypted Cloudflare Dashboard/Wrangler environment secrets (`wrangler pages secret put`).
- **Authentication & Authorization Module:**
  - Password hashing via Web Crypto **PBKDF2-HMAC-SHA256** (100,000 iterations, per-user CSPRNG salt, constant-time comparison).
  - Opaque 256-bit session tokens hashed with SHA-256 and stored in D1 `sessions`, transmitted strictly via `HttpOnly; Secure; SameSite=Lax` cookies.
  - Server-side validation of CSRF token (`X-CSRF-Token`) + `Origin`/`Referer` on state-changing routes.
  - D1-backed sliding/fixed window rate limiting (`rate_limits` table) protecting auth, verification, password reset, and agent activation endpoints.

### 3.3 Windows Agent (`apps/agent`)
- **Runtime:** C#, `.NET 10 LTS` (`net10.0-windows`, pinned via `global.json`), `.NET Worker Service` (`Microsoft.Extensions.Hosting.WindowsServices`) + embedded `ASP.NET Core Minimal API` (Kestrel).
- **Phase 3 Foundation Implemented (`apps/agent/src/Jiass.Agent`):**
  - Transparent Windows Service metadata (`JiassAgentService` / `JIASS Emulator Optimizer Agent`), graceful `AgentLifecycleWorker` startup/shutdown, and PowerShell SCM lifecycle scripts (`apps/agent/scripts/`).
  - Strictly loopback-bound Kestrel listener (`127.0.0.1:4545` default, configurable port with `AgentOptionsValidator` blocking non-loopback addresses prior to Phase 5).
  - Read-only system & health endpoints (`/api/agent/health`, `/api/agent/status`, `/api/agent/version`, `/api/agent/system/info`) using shared `ApiEnvelope<T>` JSON contracts (`ProtocolVersion = "1.0.0"`).
  - Windows DPAPI secret protection (`DpapiSecretProtector` + `DpapiSecretStore`), `Host`/`Origin`/`Sec-Fetch-Site` security middleware, constant-time token helpers, and structured JSONL rolling logs (`RollingFileLoggerProvider` with `LogSecretRedactor` and retention pruning).
- **Phase 4 Emulator Detection & Safe Process Management Implemented (`apps/agent/src/Jiass.Agent/Emulators/`):**
  - Separate `BlueStacksDetectionAdapter` and `MsiAppPlayerDetectionAdapter` implementing `IEmulatorDetectionAdapter` using multi-source weighted evidence (64/32-bit Registry Uninstall + product keys, install/ProgramData directories, canonical executable path checks, `FileVersionInfo`, and `crypt32.dll` Authenticode publisher lookup).
  - Never classifies by `HD-Player.exe` process name alone: OEM `MSI App Player` (`ProductName = BlueStacks`, `CompanyName = BlueStack Systems`, `FileDescription = MSI App Player`) is cleanly separated from `BlueStacks`.
  - Process monitoring (`WindowsProcessInspector` using `QueryFullProcessImageName` fallback + deterministic disposal) binds live `HD-Player.exe` PIDs strictly by canonical path and classifies unrecognized binaries as `unknown` (`unmatchedProcesses`).
  - Cached detection (`EmulatorDetectionCacheService`) prevents registry/filesystem flooding, enforces manual refresh cooldown, and preserves last valid detections on partial failures.
  - Fail-closed process management (`Phase4DisabledProcessAuthorizer` + `EmulatorProcessManager`): mutating HTTP process endpoints stay disabled (`403 AUTH_FORBIDDEN`) until Phase 5 authentication; authorized manager validates target identity + Session 0 restrictions honestly (`501 session0_blocked` in Session 0) and performs graceful `CloseMainWindow` shutdown before relaunch without default force-killing.
- **Phase 5 Secure LAN Pairing, Live Monitoring & Dashboard Integration Implemented:**
  - `WindowsNetworkInterfaceProvider` + `LanAddressClassifier` + `LanNetworkService`: enumerates private RFC1918 Wi-Fi/Ethernet interfaces while excluding loopback, APIPA (`169.254.x.x`), disconnected/virtual/VPN NICs, and redacting public IPs.
  - Dynamic loopback-only default (`127.0.0.1:4545`); explicit LAN toggle reloads Kestrel endpoints (`DynamicKestrelConfigProvider`) strictly on loopback + validated private IPv4 addresses (never `0.0.0.0`), reacting automatically to network changes.
  - Two-step explicit-approval pairing (`PairingManager` + `AgentSessionStore`): CSPRNG 6-digit single-use hashed code (`120s` TTL, 5-attempt lockout, rate limiting), minimal QR payload (`http://<lan-ip>:<port>/?pair=<challengeId>` with zero tokens), Host PC Approve/Reject gate, and DPAPI-encrypted SHA-256 session storage (`HttpOnly; SameSite=Lax` cookie + `X-CSRF-Token`).
  - Authenticated `/ws/v1/telemetry` (`TelemetryWebSocketManager` + `TelemetryBroadcastWorker` + `WindowsSystemTelemetrySampler`): broadcasts real `GetSystemTimes` CPU %, RAM, emulator state, and network status only while authenticated clients are connected, enforcing origin/size/rate limits and immediate close (`4001`) on revocation.
  - `apps/local-dashboard` connected to Agent HTTP + WebSocket APIs (`ConnectionAndPairingGate`, live charts, `DeviceManagementPage` pairing & approval UI, explicit offline demo fallback).
- **Implemented in Phase 6 (Optimization Engine & Gaming Profiles):**
  - Line-preserving `BluestacksConfParser` and configuration adapters (`BlueStacksConfigurationAdapter`, `MsiAppPlayerConfigurationAdapter`) verified against `v5.x` `bluestacks.conf`.
  - Hardware-adaptive gaming profiles (`performance`, `balanced`, `low_resource`, `custom`) via `OptimizationProfileService`, preflight validation + `EMU_STOP_REQUIRED` running-process guard via `OptimizationValidationService`, SHA-256 pre-change backups via `ConfigurationBackupService`, history logging via `OptimizationHistoryService`, and atomic rollback-safe `OptimizationEngine` under `SemaphoreSlim`.
- **Implemented in Phase 7 (Final Integration, Packaging & Release Verification):**
  - `CloudLicenseService`, `AgentUpdateService`, and `Ed25519SignatureVerifier` (BouncyCastle RFC 8032 SPKI validation of `licenseLeaseJwt` & release manifests + SHA-256 package staging + anti-downgrade & OS checks + DPAPI credential persistence).
  - Embedded Local Dashboard SPA (`wwwroot/`) served directly from Kestrel with `Content-Security-Policy` headers and `/api/*`-excluding SPA fallback routing.
  - WiX Toolset v5 Windows Installer ([JiassInstaller.wixproj](file:///d:/JiassServer/installer/wix/JiassInstaller.wixproj) + [Package.wxs](file:///d:/JiassServer/installer/wix/Package.wxs)) producing `JiassEmulatorOptimizer-1.0.0-win-x64.msi` with `JiassAgentService` auto-start, crash recovery, NTFS `SYSTEM`/`Administrators` ACLs, upgrade safety, and backup preservation.
  - Fail-closed, idempotent Cloudflare payment webhook abstraction ([payment-service.ts](file:///d:/JiassServer/functions/_lib/payment-service.ts), [payment.ts](file:///d:/JiassServer/functions/api/webhooks/payment.ts)). Session 0 interactive GUI emulator launch remains intentionally disabled (`501 session0_blocked`).

### 3.4 Local Browser Control Panel (`apps/local-dashboard`)
- **Framework:** React, Vite, TypeScript, Tailwind CSS, Recharts.
- **Communication Rule:** Communicates **directly and exclusively** with the Windows Agent (`http://127.0.0.1:4545` or `http://<lan-ip>:4545`), NEVER directly with Cloudflare D1 or `jiasserver.pages.dev` privileged APIs.
- **Responsive UX:** Persistent sidebar on desktop/laptop (`>=1024px`) and drawer/bottom-tab layout on mobile browsers over LAN.

---

## 4. Communication Flows

### 4.1 Flow A: Registration, Email Verification, Purchase & Agent Activation

```mermaid
sequenceDiagram
    actor User
    participant Web as SaaS Website (Cloudflare Pages)
    participant Func as Pages Functions (/api/*)
    participant D1 as Cloudflare D1 (env.DB)
    participant Agent as Windows Agent (.NET 10)

    User->>Web: Register Account
    Web->>Func: POST /api/auth/register
    Func->>Func: Validate + PBKDF2 Hash + Rate Limit
    Func->>D1: INSERT users + auth_tokens (email_verify)
    Func-->>User: Verification Email + Pending Verification State
    User->>Func: GET/POST /api/auth/verify-email (token)
    Func->>D1: Mark email_verified = 1
    User->>Web: Login & Purchase Plan
    Web->>Func: POST /api/billing/checkout + Payment Webhook
    Func->>D1: INSERT payments, subscriptions, licenses
    User->>Web: Download Windows Installer & Copy License Key
    User->>Agent: Install JiassAgentService & Enter License Key
    Agent->>Func: HTTPS POST /api/agent/activate (key, fingerprintHash, machineInfo)
    Func->>D1: Atomic batch check active count < max_devices -> INSERT devices + activations
    Func-->>Agent: deviceId + deviceSecret + Ed25519 Signed License Lease
    Agent->>Agent: DPAPI Encrypt Credential & Lease
```

### 4.2 Flow B: LAN Device Pairing & Real-Time Control

```mermaid
sequenceDiagram
    actor HostUser as User on Host PC
    actor MobileUser as User on LAN Phone/Laptop
    participant LocalUI as Host Browser (127.0.0.1:4545)
    participant MobileUI as Mobile Browser (LAN-IP:4545)
    participant Agent as Windows Agent API/WS
    participant Emu as HD-Player.exe (User Session)

    HostUser->>LocalUI: Click "Pair LAN Device"
    LocalUI->>Agent: POST /api/v1/pairing/sessions (Authenticated Host Session)
    Agent-->>LocalUI: 6-digit Pairing Code + QR URL (TTL 120s) + Detected LAN IPs
    MobileUser->>MobileUI: Scan QR or Open http://LAN-IP:4545
    MobileUI->>Agent: POST /api/v1/pairing/redeem (code, deviceLabel)
    Agent->>Agent: Verify Code, Enforce Lockout, Issue Paired Client Token
    Agent-->>MobileUI: Authenticated LAN Session
    MobileUI->>Agent: WS Connect /ws/v1/telemetry
    loop Every 1s
        Agent-->>MobileUI: Telemetry Frame (CPU, RAM, GPU, Instance States)
    end
    MobileUser->>MobileUI: Tap "Restart BlueStacks Instance"
    MobileUI->>Agent: POST /api/v1/emulators/bluestacks/instances/Pie64/restart
    Agent->>Emu: Stop instance -> Relaunch in Active Console Session
    Agent-->>MobileUI: Restart Success + Updated Instance State
```

---

## 5. Monorepo Structure & Dependency Rules

```text
JiassServer/
├── apps/
│   ├── web/                 # Next.js static export SaaS Portal, Customer & Admin Dashboards
│   ├── local-dashboard/     # React + Vite + Recharts Local/LAN Control Panel
│   └── agent/               # C# .NET 10 LTS Windows Service + Local Minimal API
├── functions/               # Cloudflare Pages Functions (/api/*) bound to D1
├── db/
│   ├── migrations/          # Cloudflare D1 SQLite migrations (0001_..., 0002_...)
│   └── seeds/               # Local D1 dev seed data
├── packages/
│   ├── design-tokens/       # Shared CSS variables, Tailwind theme preset, Inter tokens
│   └── contracts/           # Shared TS types & Zod/JSON schemas (Cloud + Local DTOs)
├── installer/
│   └── wix/                 # WiX Toolset v4/v5 MSI + Burn bootstrapper
├── scripts/                 # Build, packaging, D1 migration & CI verification scripts
├── wrangler.toml            # Cloudflare Pages & D1 environment bindings (added in Phase 2)
└── docs/                    # Architecture, D1 DB, API, Security, Roadmap, Progress
```

**Strict Dependency Rules:**
- `apps/web` and `apps/local-dashboard` may import `packages/design-tokens` and `packages/contracts`.
- `functions/` may import `packages/contracts` (validation schemas & DTO types) and MUST NEVER expose internal secrets or D1 bindings to `apps/web`.
- `apps/local-dashboard` MUST NEVER call `https://jiasserver.pages.dev` or embed cloud credentials; it talks solely to the Windows Agent.
- `apps/agent` bundles `apps/local-dashboard/dist` into `wwwroot/` at packaging time.

---

## 6. Open Architectural Questions

1. **Outbound Email Service for Auth Flows:** Select the transactional email API (e.g., Resend, Postmark, Mailgun, Brevo) that Cloudflare Pages Functions will call for email verification and password reset emails.
2. **Payment Provider:** Confirm payment processor (Stripe, Paddle, Lemon Squeezy, etc.) for checkout and subscription webhook processing inside Cloudflare Pages Functions.
3. **Agent Binary Hosting:** Confirm whether Agent `.msi`/`.exe` installers will be stored in **Cloudflare R2** (via `env.RELEASES_BUCKET` binding) or **GitHub Releases**.
4. **LAN Transport Security (HTTP vs Local HTTPS):** Confirm HTTP on Private/Home LAN (`http://<lan-ip>:4545` per prompt example) paired with Private-network firewall scoping & Public Wi-Fi auto-disable vs self-signed HTTPS mobile trust flow.
5. **Host PC Bootstrap Auth:** Confirm whether `127.0.0.1:4545` authenticates initially via a local Host Setup PIN/Tray helper or via License Key unlock.
6. **GPU Telemetry Reliability in Session 0:** Benchmark PDH/DXGI counters from a Windows Service across NVIDIA/AMD/Intel GPUs in Phase 3 before committing GPU metric guarantees.
