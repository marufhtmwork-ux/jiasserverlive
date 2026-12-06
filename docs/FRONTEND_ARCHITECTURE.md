# JIASS Emulator Optimizer — Frontend Architecture (Phase 1)

## 1. Monorepo Frontend Layout

The frontend spans two independent applications sharing design tokens and TypeScript API/DTO contracts:

| Package / App | Purpose | Stack | Output Artifact |
| --- | --- | --- | --- |
| `packages/design-tokens` | Color tokens, CSS variables, Tailwind preset, Inter typography rules | TypeScript, CSS, Tailwind Preset | Shared source module |
| `packages/contracts` | Shared DTO types, error codes, and typed client interfaces (`ICloudAuthClient`, `ICustomerPortalClient`, `IAdminPortalClient`, `ILocalAgentClient`) | TypeScript (Strict Mode) | Shared type module |
| `apps/web` | Public SaaS Website, Auth UI, Customer Portal, Admin Dashboard | Next.js 15 (`output: 'export'`), React 19, TypeScript, Tailwind CSS | `apps/web/out/` (for Cloudflare Pages `jiasserver.pages.dev`) |
| `apps/local-dashboard` | Independent Local & LAN Emulator Control Panel | React 19, Vite 6, TypeScript, Tailwind CSS, Recharts 3, `@fontsource/inter` | `apps/local-dashboard/dist/` (bundled into Agent `wwwroot` in Phase 3) |

---

## 2. Static Export & Separation Guarantees

1. **Next.js Static Export (`apps/web/next.config.ts`):**
   - Configured with `output: 'export'`, `trailingSlash: true`, and `images: { unoptimized: true }`.
   - Zero Next.js Server Actions, zero SSR `cookies()`/`headers()`, and zero Next.js API routes.
   - URL query-dependent screens (`/auth/reset-password`, `/auth/verify-email`) wrap `useSearchParams()` inside React `<Suspense>` boundaries.
   - Compatible with Cloudflare Pages static asset hosting alongside native Cloudflare Pages Functions (`functions/api/*`) added in Phase 2.
2. **Independence of `apps/local-dashboard`:**
   - Has zero imports from `apps/web` and zero references to cloud database credentials.
   - Self-hosts `Inter` via `@fontsource/inter` so the Local Control Panel renders crisply even on offline LAN subnets.
3. **Zero Fake Network Calls:**
   - All interactions mutate browser-local React Demo State (`DemoStateProvider` in `apps/web`, `LocalDemoProvider` in `apps/local-dashboard`).
   - Every dashboard, telemetry metric, monitoring chart, emulator card, and confirmation modal explicitly labels values as **DEMO DATA / Phase 1 UI Preview**.

---

## 3. Complete Route Inventory

### 3.1 Public Website (`apps/web`)
| Route | Description |
| --- | --- |
| `/` | Marketing Landing Page (Hero, Product Intro, BlueStacks & MSI Adapter Showcase, Key Features, Performance Features, How It Works, Pricing, FAQ Accordion, Footer) |
| `/pricing` | Basic, Pro, Premium Plan cards, Monthly/Annual billing toggle, Plan Comparison Matrix, Demo Checkout modal |
| `/auth/login` | Login form with client validation, show/hide password toggle, Demo state preview |
| `/auth/register` | Registration form with password strength meter and transparent service consent |
| `/auth/forgot-password` | Password reset request flow + generic non-enumerating demo notice |
| `/auth/reset-password` | Token-aware password reset form (`<Suspense>` around `useSearchParams`) |
| `/auth/verify-email` | Multi-state Email Verification UI (`pending`, `verified`, `expired`, resend cooldown) |

### 3.2 Customer Dashboard (`apps/web/src/app/dashboard/*`)
| Route | Description |
| --- | --- |
| `/dashboard` | Customer Overview (Account card, Active license, Subscription validity, Bound PCs count, Agent download quick card) |
| `/dashboard/licenses` | License cards, device limit progress bar, Claim License modal |
| `/dashboard/devices` | Bound Windows PCs table, search/status filter, Revoke Device confirmation dialog |
| `/dashboard/download` | Stable/Beta channel selector, version & SHA-256 placeholder, installation & `:4545` guide |
| `/dashboard/settings` | Profile, Password security, Active session management (revoke confirmation), Account preferences |

### 3.3 Admin Dashboard (`apps/web/src/app/admin/*`)
| Route | Description |
| --- | --- |
| `/admin` | Admin Overview KPIs, recent audit preview, quick shortcuts |
| `/admin/customers` | Paginated customer table, search/status filter, Suspend/Reactivate confirmation |
| `/admin/licenses` | Search/status filter, Generate License modal, Activate/Revoke confirmations |
| `/admin/plans` | Plan catalog cards + Edit/Create Plan modal |
| `/admin/devices` | Global bound PCs monitor, search/filter, Force Revoke confirmation |
| `/admin/releases` | Agent releases table + Publish Release metadata modal |
| `/admin/payments` | Paginated transactions table, status filter, webhook detail modal |
| `/admin/audit-logs` | Actor/action filterable audit feed, JSON payload modal, pagination |
| `/admin/support` | Support ticket queue, status switcher, conversation thread & demo reply |
| `/admin/settings` | Security & licensing policy controls + Cloudflare D1/Pages integration status |

### 3.4 Local Emulator Control Panel (`apps/local-dashboard`)
Single-page React application with 9 responsive views (`LocalShell` desktop sidebar + mobile slide-over drawer + mobile bottom quick navigation):
1. `overview` — Agent connection status (`Connected` / `Offline` preview toggle), CPU/RAM/GPU KPIs, Total & Available RAM, Running emulator summary, Recharts Performance Overview, Recent Activity
2. `emulators` — Separate **BlueStacks** (`BlueStacksAdapter`) & **MSI App Player** (`MsiAppPlayerAdapter`) cards with install status, running status, version, instance selector, Open Emulator, Restart (with confirmation), Stop
3. `optimizer` — Balanced, Performance, Gaming profile cards, Optimization Summary diff, Apply Profile confirmation, Config Backup & Restore snapshots
4. `profiles` — Gaming Profiles library with genre filter, search, and detail modal
5. `monitor` — Individual CPU, RAM, GPU Recharts graphs, Performance History switcher, `HD-Player.exe` Process Information table
6. `configuration` — Safe bounded sliders/selects for CPU cores, RAM MB, FPS, Resolution, DPI, Graphics Renderer + Preview modal
7. `devices` — Current PC info, LAN IP placeholder (`http://192.168.1.105:4545`), QR pairing modal, Paired browser list + Revoke confirmation
8. `license` — Local license/lease status card and link to `https://jiasserver.pages.dev`
9. `settings` — General LAN rules, Monitoring Interval (`1s`/`2s`/`5s`), Appearance, Startup preferences, Agent info

---

## 4. Known Phase 1 Limitations

1. **No Backend Persistence:** Reloading the browser resets Demo state back to initial fixture datasets.
2. **No Real Hardware/Emulator Telemetry:** CPU, RAM, GPU, and `HD-Player.exe` metrics are explicitly static/simulated Phase 1 `DEMO DATA`.
3. **No Live LAN WebSocket or OTP Verification:** Pairing codes and LAN URLs are placeholders until Phases 3–5.
4. **No Real Installer Binary:** Download buttons display placeholder metadata until Windows Agent & WiX packaging in Phases 3 & 7.
