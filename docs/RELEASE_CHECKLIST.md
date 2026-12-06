# JIASS Emulator Optimizer — Release Checklist & Manual Acceptance Plan

**Version:** `1.0.0`
**Target Cloud Origin:** `https://jiasserver.pages.dev`
**MSI Artifact:** `artifacts/release/JiassEmulatorOptimizer-1.0.0-win-x64.msi` (`40.89 MB`)

---

## 1. Automated Verification Gates (Completed)

- [x] `dotnet build apps/agent/JiassAgent.slnx -c Release` (`0` warnings, `0` errors)
- [x] `dotnet test apps/agent/JiassAgent.slnx -c Release` (**`47/47`** xUnit tests passing, including Ed25519 lease & manifest checks, SHA-256 staging/rollback, Session 0 blocks, Host-only CSRF guards, LAN discovery & WS auth)
- [x] `pnpm typecheck` (`0` errors across contracts, design-tokens, `apps/web`, `apps/local-dashboard`, `functions/`)
- [x] `pnpm lint` (`0` errors, **`0` warnings** after resolving both `react-hooks/exhaustive-deps` warnings)
- [x] `pnpm test` (`vitest run`: **`17/17`** tests passing across `frontend-client.test.ts`, `workerd-crypto.benchmark.test.ts`, and `backend.integration.test.ts` including payment webhook HMAC/idempotency tests)
- [x] `pnpm build` (Next.js `25/25` static routes + Vite bundle)
- [x] Production bundle secret/demo scan verified zero embedded secrets or reachable demo triggers
- [x] WiX v5 MSI package built cleanly via `scripts/package-release.ps1`

---

## 2. Manual Real-Windows & Emulator Acceptance Test Plan

*(Status: **[UNTESTED IN ELEVATED LIVE ENV]** — Requires Administrator elevation on Windows + physical LAN device + explicit user approval before modifying live emulator config.)*

| # | Test Scenario | Procedure | Expected Outcome | Status |
|---|---|---|---|---|
| **M-01** | Fresh MSI Installation | Run `msiexec /i artifacts/release/JiassEmulatorOptimizer-1.0.0-win-x64.msi` as Administrator. | Service `JiassAgentService` created (`Automatic`), started in Session 0, `%ProgramData%\JIASS\Agent` ACLs locked to `SYSTEM`/`Administrators`, Start Menu shortcut created. | **Pending Manual Test** |
| **M-02** | Windows Restart & Auto-Start | Reboot Windows PC without logging in or log in after reboot. | `http://127.0.0.1:4545/api/agent/status` reports `isWindowsService: true`, `sessionId: 0`. | **Pending Manual Test** |
| **M-03** | Service Stop / Start Lifecycle | Run `manage-service.ps1 -Action restart`. | Service stops cleanly and restarts within 5s without corrupting DPAPI state. | **Pending Manual Test** |
| **M-04** | Localhost Dashboard Connection | Open `http://127.0.0.1:4545` in Edge/Chrome on host PC. | Automatically establishes loopback Host session and loads live WebSocket telemetry. | **Pending Manual Test** |
| **M-05** | LAN Firewall & Mobile Phone Pairing | Run `configure-firewall.ps1 -Action enable`; enable LAN Mode; scan QR & enter 6-digit code on iOS/Android phone; click **Approve** on Host PC. | Phone unlocks live CPU/RAM telemetry, WebSocket shows `Live WS`, and Host-only mutations stay blocked on phone. | **Pending Manual Test** |
| **M-06** | Device Revocation | Click **Revoke** on Host PC under **Device Management**. | Phone WebSocket disconnects immediately with code `4001` and returns to Pairing screen. | **Pending Manual Test** |
| **M-07** | Simultaneous BlueStacks & MSI Detection | Launch BlueStacks 5 and MSI App Player simultaneously (both `HD-Player.exe`). | Both appear distinctly in **Emulator Manager** with matched PIDs and zero misattribution. | **Pending Manual Test** |
| **M-08** | Live Config Backup, Apply & Rollback | With approval, stop MSI App Player; create manual backup; apply `Balanced`; inspect `bluestacks.conf`; click **Rollback Last Change**. | Running guard blocks edits while running (`409 EMU_STOP_REQUIRED`); stopped apply writes keys preserving `bst.guid`/comments; rollback restores exact original SHA-256. | **Pending Manual Test** *(live `bluestacks.conf` preserved untouched during dev)* |
| **M-09** | MSI Upgrade & Uninstall Preservation | Build v1.0.1 MSI, upgrade over v1.0.0; then uninstall default (no `PURGE_USER_DATA=1`). | Backups in `%ProgramData%\JIASS\Agent\backups\` remain intact across upgrade AND uninstall. | **Pending Manual Test** |

---

## 3. Pre-Launch Operational Gates (Pending Stakeholder Input)

- [ ] **Authenticode Certificate Signing:** Obtain OV/EV certificate and sign `JiassEmulatorOptimizer-1.0.0-win-x64.msi` with `signtool.exe`.
- [ ] **Outbound Email Provider:** Supply `EMAIL_PROVIDER=resend` + verified domain `EMAIL_FROM` + `EMAIL_API_KEY` secret in Cloudflare Pages.
- [ ] **Payment Gateway Selection:** Select Stripe / Paddle / Lemon Squeezy, configure `PAYMENT_WEBHOOK_SECRET`, and wire customer checkout URL in `apps/web` pricing modal.
- [ ] **Cloudflare Edge Secrets & Deployment:** Populate `jiass-db-prod` D1 UUID in `wrangler.toml`, apply remote migration, set secrets (`PASSWORD_PEPPER`, `LICENSE_HMAC_SECRET`, `LEASE_ED25519_PRIVATE_KEY`), run `bootstrap-admin.mjs`, and deploy `https://jiasserver.pages.dev`.
