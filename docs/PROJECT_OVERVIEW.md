# JIASS Emulator Optimizer — Project Overview

## 1. Executive Summary

**JIASS Emulator Optimizer** is a commercial SaaS-based Android Emulator Optimization and Remote Management Platform for Windows. It enables gamers, power users, and operators running **BlueStacks** and **MSI App Player** (`HD-Player.exe`) on a Windows PC to license the platform online at `https://jiasserver.pages.dev`, install a transparent Windows Background Service Agent, monitor host and emulator performance in real time, apply safe optimization profiles with automated configuration backups, and control emulators from:

- The **same Windows PC** (`http://127.0.0.1:4545`)
- Another **laptop on the same Wi-Fi/LAN** (`http://<lan-ip>:4545`)
- A **mobile phone on the same Wi-Fi/LAN** (`http://<lan-ip>:4545`)

All emulator operations execute strictly on the Windows PC where the Agent is installed. The v1 commercial release supports **LAN-only remote access**; cloud-relayed WAN remote access is explicitly out of scope for the initial MVP.

---

## 2. Business & Commercial Model

- **Commercial SaaS + Licensed Desktop Agent:** Customers purchase a subscription plan or timed license via the online SaaS Website (`https://jiasserver.pages.dev`).
- **Per-Device Licensing & Enforcement:** Each license enforces a configurable `max_devices` limit, expiration timestamp (`expires_at`), and administrative revocation status.
- **Activation & Binding:** Installing the Windows Agent binds the Windows machine (via hashed hardware/OS device fingerprint) to an active license up to the plan's device limit, recorded in `devices` and `activations`.
- **Subscription Lifecycle:** Plans support active renewals, expiration grace/lockout behavior, upgrades/device limits, and customer self-service device deactivation (policy configurable).
- **Administrative Control:** Platform administrators manage customers (`users`), generate/activate/deactivate/revoke licenses, configure `plans`, publish signed Agent updates (`agent_releases`), review support tickets, and inspect immutable `audit_logs`.

---

## 3. Target Scope & Boundaries

### 3.1 Supported Emulators (v1 MVP)

1. **BlueStacks Android Emulator** (`HD-Player.exe`)
2. **MSI App Player** (`HD-Player.exe`)

Because both emulators share the `HD-Player.exe` binary name, the Windows Agent uses **separate emulator adapters** (`BlueStacksAdapter` and `MsiAppPlayerAdapter`) and disambiguates instances by installation path, Windows Registry keys, binary digital signature/version metadata, data directory, and command-line arguments.

### 3.2 Explicit Non-Goals (MVP)

- **No Cloud-Relayed Remote Control:** Remote control outside the customer's local subnet (WAN/internet tunneling) is excluded from v1 MVP.
- **No Stealth or Hidden Behavior:** The Agent MUST run as a visible, transparent Windows Service (`JIASS Emulator Optimizer Agent`) with clean installation and uninstallation.
- **No Unrestricted Remote Shell Execution:** The Local API exposes strictly typed, allowlisted operations only.
- **No Unbacked Config Mutations:** Optimization changes MUST create a verifiable configuration backup before modifying emulator configuration files.
- **No Non-Windows Agents:** Host agent targets Windows 10/11 (x64) only in v1.
- **No External BaaS (No Supabase / Firebase / PostgreSQL):** All cloud hosting, APIs, auth, and relational storage run exclusively on the **Cloudflare ecosystem** (Cloudflare Pages, Cloudflare Pages Functions, Cloudflare D1).

---

## 4. The Four Primary Systems

| System | Purpose | Primary Stack | Workspace Path |
| --- | --- | --- | --- |
| **A. SaaS Website** | Marketing landing page, auth UI, customer portal, billing/licenses, device management, support, admin dashboard | Next.js (static export), TypeScript, Tailwind CSS, `shadcn/ui` on Cloudflare Pages (`https://jiasserver.pages.dev`) | `apps/web` |
| **B. Cloud Backend** | Custom Auth (register/login/email verification/password reset/RBAC), sessions, rate limiting, D1 SQLite persistence, license verification, device binding, release manifests | Cloudflare Pages Functions (Workers runtime) + Cloudflare D1 (`env.DB`) + encrypted Cloudflare secrets | `functions/`, `db/` |
| **C. Windows Agent** | Transparent Windows Service, Local REST/WS API, static SPA host, license verification, telemetry, emulator adapters, optimization engine | C#, `.NET 10 LTS`, Worker Service, ASP.NET Core Minimal API | `apps/agent` |
| **D. Local Browser Control Panel** | Responsive desktop/laptop/mobile browser UI communicating directly with the Windows Agent over LAN | React, Vite, TypeScript, Tailwind CSS, Recharts | `apps/local-dashboard` |

Supporting workspace packages and tooling:
- `packages/design-tokens` — Shared dark gaming theme palette, `Inter` typography rules, and Tailwind presets.
- `packages/contracts` — Shared API request/response DTOs, error codes, and WebSocket message contracts.
- `installer/wix` — WiX Toolset MSI/EXE installer, service registration, firewall scoping, and uninstaller.

---

## 5. Core Product Features Matrix (28 Features)

| # | Feature | Primary System(s) | Target Phase |
| --- | --- | --- | --- |
| 1 | User Authentication (Register, Login, Verify, Reset, RBAC) | Website, Cloudflare Pages Functions + D1 | Phase 1 (UI), Phase 2 (Backend) |
| 2 | License Purchase | Website, Cloudflare Pages Functions + D1 | Phase 1 (UI), Phase 2 (Backend) |
| 3 | License Activation | Cloudflare Pages Functions + D1, Windows Agent | Phase 2, Phase 3 |
| 4 | Device Binding | Cloudflare Pages Functions + D1, Windows Agent | Phase 2, Phase 3 |
| 5 | Device Limits | Cloudflare Pages Functions + D1, Website (Admin/Customer) | Phase 2 |
| 6 | Subscription Expiration | Cloudflare Pages Functions + D1, Windows Agent | Phase 2, Phase 3 |
| 7 | Agent Installation | WiX Installer, Windows Agent | Phase 3, Phase 7 |
| 8 | Windows Startup Service | Windows Agent, WiX Installer | Phase 3, Phase 7 |
| 9 | Emulator Detection | Windows Agent | Phase 4 |
| 10 | BlueStacks Integration | Windows Agent (`BlueStacksAdapter`) | Phase 4 |
| 11 | MSI App Player Integration | Windows Agent (`MsiAppPlayerAdapter`) | Phase 4 |
| 12 | HD-Player Process Management | Windows Agent | Phase 4 |
| 13 | Emulator Restart | Windows Agent, Local Dashboard | Phase 4, Phase 5 |
| 14 | CPU Monitoring | Windows Agent, Local Dashboard | Phase 3, Phase 5 |
| 15 | RAM Monitoring | Windows Agent, Local Dashboard | Phase 3, Phase 5 |
| 16 | GPU Monitoring | Windows Agent, Local Dashboard | Phase 3, Phase 5 |
| 17 | Performance Monitoring (Real-Time) | Windows Agent, Local Dashboard | Phase 5 |
| 18 | Safe Optimization Profiles | Windows Agent, Local Dashboard | Phase 6 |
| 19 | FPS Configuration (Where Supported) | Windows Agent Adapters, Local Dashboard | Phase 6 |
| 20 | Resolution Configuration (Where Supported) | Windows Agent Adapters, Local Dashboard | Phase 6 |
| 21 | CPU/RAM Configuration (Where Supported) | Windows Agent Adapters, Local Dashboard | Phase 6 |
| 22 | Configuration Backup | Windows Agent, Local Dashboard | Phase 6 |
| 23 | Configuration Restore | Windows Agent, Local Dashboard | Phase 6 |
| 24 | LAN Device Pairing | Windows Agent, Local Dashboard | Phase 5 |
| 25 | Mobile Browser Control | Local Dashboard, Windows Agent | Phase 1 (UI), Phase 5 (Live) |
| 26 | Laptop Browser Control | Local Dashboard, Windows Agent | Phase 1 (UI), Phase 5 (Live) |
| 27 | Agent Version Management | Pages Functions + D1, Website (Admin), Agent | Phase 2, Phase 3, Phase 7 |
| 28 | Audit Logging | Pages Functions + D1, Windows Agent, Website (Admin) | Phase 2, Phase 3, Phase 7 |

---

## 6. Design System Specification

All interfaces (SaaS Landing, Customer Dashboard, Admin Dashboard, and Local Browser Control Panel) share one unified gaming-grade dark visual language:

| Token | Hex Value | Usage |
| --- | --- | --- |
| Background | `#090D18` | Primary application canvas |
| Card Surface | `#111827` | Elevated cards, panels, sidebars |
| Primary Accent | `#7C3AED` | Primary CTAs, active nav highlights, brand glow |
| Secondary Accent | `#06B6D4` | Real-time telemetry charts, info badges, LAN status |
| Success | `#22C55E` | Active license, running emulator, healthy service |
| Warning | `#F59E0B` | Pending state, resource pressure, expiring license |
| Typography | `Inter` | Clean sans-serif UI + tabular numerals for live metrics |

---

## 7. Workspace & Environment Inspection Findings (Phase 0)

Inspected workspace `d:\JiassServer` at project initialization:

- **Repository State:** Greenfield directory (now initialized with Phase 0 monorepo folder layout and documentation; `.git` not yet initialized).
- **Verified Local Toolchain:**
  - `node`: `v26.13.0`
  - `npm`: `11.20.0`
  - `pnpm`: `12.16.1`
  - `git`: `2.56.1.windows.1`
  - `dotnet`: `8.0.302` SDK installed
- **Missing Tools Requiring Installation Before Relevant Phases:**
  - **Cloudflare `wrangler` CLI:** Not installed globally yet (can be installed locally via `pnpm` devDependency or global install before Phase 2 local D1 + Pages Functions dev).
  - **.NET 10 LTS SDK:** Target stack specifies `.NET 10 LTS`; currently only `.NET 8.0.302` is installed locally — required before Phase 3.
  - **WiX Toolset (`wix` CLI):** Not found in `PATH` — required before Phase 7 installer packaging.

---

## 8. Open Product & Business Questions

The following details require stakeholder confirmation before or during implementation rather than assuming defaults:

1. **Outbound Email Provider (Verification & Password Reset):** Cloudflare Workers/Pages Functions does not natively send arbitrary external transactional email without an outbound email API (e.g., Resend, Postmark, Mailgun, Brevo, or SMTP relay). Which provider will deliver email verification and password reset links?
2. **Payment Provider:** Which payment processor will handle checkout and recurring billing (e.g., Stripe, Paddle, Lemon Squeezy, or manual/regional gateway)?
3. **Agent Release Binary Storage:** Should published Windows Agent installers (`.msi`/`.exe`) be stored in **Cloudflare R2** (recommended within Cloudflare ecosystem) or **GitHub Releases**, referenced by `agent_releases` in D1?
4. **Pricing Tiers & Device Limits:** What are the initial commercial plans (`plans`), device limits (`default_max_devices`), offline lease grace duration (e.g., 24h vs 72h), and self-deactivation cooldown rules?
5. **License Key Display Policy:** Should the Customer Dashboard allow retrieving plaintext license keys after issuance (requiring envelope encryption in D1) or reveal once at creation and show masked keys (`JIASS-••••-••••-AB12`) thereafter?
6. **Target Windows & Emulator Versions:** Confirm minimum Windows OS (e.g., Windows 10 21H2+ / Windows 11 x64) and BlueStacks / MSI App Player versions (`v5.x` vs legacy).
