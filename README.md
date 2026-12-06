# JIASS Emulator Optimizer

Commercial SaaS-based Android Emulator Optimization and Remote Management Platform supporting **BlueStacks (`HD-Player`)** and **MSI App Player (`HD-Player`)** on Windows with LAN-first remote control.

- **Production Cloud URL:** `https://jiasserver.pages.dev`
- **Cloud Stack:** Cloudflare Pages + Cloudflare Pages Functions + Cloudflare D1 (SQLite)
- **Local Stack:** C# `.NET 10 LTS` Windows Service + ASP.NET Core Minimal API + React/Vite/Recharts Local Control Panel

## Project Status

- **Current Phase:** Phase 7 — Final Integration, Windows Installer & Release Preparation (Complete — Awaiting Production Deployment Approval)
- **Progress Tracker:** See [docs/PROGRESS.md](docs/PROGRESS.md)
- **Release Package:** Run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package-release.ps1` (outputs `artifacts/release/JiassEmulatorOptimizer-1.0.0-win-x64.msi`)

## Monorepo Structure

```text
JiassServer/
├── apps/
│   ├── web/               # Next.js SaaS Website, Customer Portal & Admin Dashboard
│   ├── local-dashboard/   # React + Vite + Recharts Local & LAN Browser Control Panel
│   └── agent/             # C# .NET 10 LTS Windows Service + ASP.NET Core Minimal API
├── functions/             # Cloudflare Pages Functions (Backend APIs + D1 Bindings)
├── db/
│   ├── migrations/        # Cloudflare D1 SQLite migrations
│   └── seeds/             # Local development seed SQL
├── packages/
│   ├── design-tokens/     # Shared dark gaming theme tokens & Tailwind presets
│   └── contracts/         # Shared API DTOs, WebSocket message schemas & error codes
├── installer/
│   └── wix/               # WiX Toolset MSI / Burn installer definitions
├── scripts/               # Build, packaging & verification scripts
└── docs/                  # Phase 0 architecture, database, API, security & roadmap docs
```

## Documentation Index

- [Project Overview](docs/PROJECT_OVERVIEW.md)
- [System Architecture](docs/SYSTEM_ARCHITECTURE.md)
- [Database Design](docs/DATABASE_DESIGN.md)
- [API Specification](docs/API_SPECIFICATION.md)
- [Security Architecture](docs/SECURITY_ARCHITECTURE.md)
- [Development Roadmap](docs/DEVELOPMENT_ROADMAP.md)
- [Project Progress](docs/PROGRESS.md)
- [Installation Guide](docs/INSTALLATION_GUIDE.md)
- [User Guide](docs/USER_GUIDE.md)
- [Production Deployment Runbook](docs/PRODUCTION_DEPLOYMENT.md)
- [Security Audit](docs/SECURITY_AUDIT.md)
- [Release Checklist](docs/RELEASE_CHECKLIST.md)
- [Phase 7 Completion Report](docs/PHASE_7_REPORT.md)
