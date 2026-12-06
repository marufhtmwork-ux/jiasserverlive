# JIASS Emulator Optimizer — Design System & UI Components

## 1. Shared Design Tokens (`packages/design-tokens`)

Defined in `packages/design-tokens/src/tokens.css` and `packages/design-tokens/src/tailwind.preset.ts`:

| Token | CSS Variable | Hex Value | Role |
| --- | --- | --- | --- |
| Background | `--jiass-bg` | `#090D18` | Primary dark navy canvas |
| Background Elevated | `--jiass-bg-elevated` | `#0D1322` | Nested inputs, headers, table heads |
| Surface | `--jiass-surface` | `#111827` | Cards, sidebars, modals |
| Surface Hover | `--jiass-surface-hover` | `#172136` | Interactive row/button hover |
| Border | `--jiass-border` | `#253047` | Standard card & table dividers |
| Primary | `--jiass-primary` | `#7C3AED` | Primary actions, active selections, brand glow |
| Secondary | `--jiass-secondary` | `#06B6D4` | Telemetry accents, LAN URLs, secondary badges |
| Success | `--jiass-success` | `#22C55E` | Active licenses, running instances, verified states |
| Warning | `--jiass-warning` | `#F59E0B` | Demo badges, pending states, safety notices |
| Danger | `--jiass-danger` | `#EF4444` | Revoke actions, suspended/offline alerts |
| Font | `--jiass-font-sans` | `Inter` | Clean UI sans-serif across all apps |

---

## 2. Reusable Components (`apps/web/src/components/`)

### 2.1 UI Primitives (`src/components/ui/`)
- **`Button` (`button.tsx`):** `primary`, `secondary`, `outline`, `ghost`, `danger` variants; `sm`, `md`, `lg`, `icon` sizes; accessible focus rings.
- **`Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` (`card.tsx`):** Dark gaming gradient cards with consistent spacing.
- **`Badge` (`badge.tsx`):** Semantic pill indicators (`default`, `primary`, `secondary`, `success`, `warning`, `danger`).
- **`Input`, `Textarea`, `Select`, `Label` (`input.tsx`):** Accessible form fields styled against `#0D1322` elevated backgrounds.
- **`Modal` & `ConfirmDialog` (`dialog.tsx`):** Keyboard Escape close, backdrop click close, ARIA dialog roles, and safe confirmation guardrails.
- **`Tabs` (`tabs.tsx`):** Accessible role-based tab switcher with optional count badges.
- **`TableWrapper`, `DataTable`, `Th`, `Td`, `Pagination` (`table.tsx`):** Responsive horizontally scrollable tables with page navigation.
- **`ToastProvider` & `useToast` (`toast.tsx`):** Auto-dismissible non-blocking notifications (`info`, `success`, `warning`).
- **`BrandLogo` (`brand-logo.tsx`):** Custom SVG geometric shield emblem + JIASS wordmark.
- **`DemoBanner` (`demo-banner.tsx`):** Persistent Phase 1 UI notice clarifying demo state boundaries.

### 2.2 Shells & Marketing Components (`apps/web`)
- **`PublicHeader` & `PublicFooter` (`src/components/layout/`):** Sticky header with responsive mobile nav drawer and multi-column footer.
- **`PortalShell`, `CustomerShell`, `AdminShell` (`src/components/layout/`):** Responsive sidebar navigation (`w-64` desktop, slide-over drawer mobile) with active route highlighting.
- **`PricingShowcase` (`src/components/marketing/pricing-comparison.tsx`):** Billing cycle toggle, 3-plan grid, comparison matrix, and Demo Checkout modal.
- **`FaqAccordion` (`src/components/marketing/faq-accordion.tsx`):** Interactive expandable FAQ rows.
- **`AuthShell` (`src/components/auth/auth-shell.tsx`):** Shared authentication card frame.

---

## 3. Reusable Components (`apps/local-dashboard/src/`)

Kept cleanly independent from `apps/web` inside `apps/local-dashboard/src/components/`:

- **`ui-kit.tsx`:** Self-contained `Button`, `Card`, `Badge`, `DemoDataPill`, `Input`, `Select`, `Modal`, `ConfirmDialog`, `LocalToastProvider`, `useLocalToast`.
- **`LocalShell.tsx`:** Desktop sidebar (`9` views), Agent Connected/Offline preview toggle, mobile slide-over drawer, and sticky mobile bottom quick-nav bar (`Overview`, `Emulators`, `Optimizer`, `Profiles`, `More`).
- **Page Views (`src/pages/`):** `OverviewPage`, `EmulatorManagerPage`, `PerformanceOptimizerPage`, `GamingProfilesPage`, `SystemMonitorPage`, `ConfigurationPage`, `DeviceManagementPage`, `LicenseInfoPage`, `SettingsPage`.
