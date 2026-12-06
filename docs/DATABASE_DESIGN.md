# JIASS Emulator Optimizer — Database Design (Cloudflare D1)

## 1. Database Engine & Design Rules

The cloud persistence layer uses **Cloudflare D1** (SQLite-compatible serverless SQL database) accessed exclusively from **Cloudflare Pages Functions** via the `env.DB` binding.

### Core Engineering Rules

1. **Foreign Keys Enforced:** Every migration enables `PRAGMA foreign_keys = ON;` and declares explicit `FOREIGN KEY (...) REFERENCES ...` constraints.
2. **Parameterized Prepared Statements Only:** Every query in `functions/` MUST use `env.DB.prepare("...").bind(...)`. Dynamic SQL string interpolation of user input is strictly forbidden.
3. **Atomic Concurrency Control (SQLite/D1 Pattern):** Because SQLite/D1 does not support PostgreSQL `SELECT ... FOR UPDATE`, concurrent operations—such as enforcing `max_devices` during license activation—MUST execute inside `env.DB.batch([...])` or conditional atomic `UPDATE`/`INSERT ... SELECT` statements verifying active device count within a single write transaction.
4. **Environment Separation:**
   - **Local Development:** Local Miniflare D1 SQLite via `wrangler pages dev` / `wrangler d1 migrations apply jiass-db-local --local`.
   - **Preview:** Isolated preview D1 database (`jiass-db-preview`) configured in `wrangler.toml`.
   - **Production:** Isolated production D1 database (`jiass-db-prod`) bound exclusively to `https://jiasserver.pages.dev`.
5. **No Plaintext Passwords or Session Tokens:** Passwords use Web Crypto PBKDF2-HMAC-SHA256 hashes + per-user CSPRNG salts; session tokens, verification tokens, reset tokens, license keys, and agent device secrets are stored as cryptographic hashes (`SHA-256` / `HMAC-SHA256`).
6. **Local Agent Persistence Boundary:** LAN pairing records, DPAPI-protected license leases, local config backup metadata, and local operational events live on the customer's Windows PC inside `%ProgramData%\JIASS\Agent\agent.db` (SQLite).

---

## 2. Cloudflare D1 Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "authenticates"
    USERS ||--o{ AUTH_TOKENS : "verifies_or_resets"
    USERS ||--o{ SUBSCRIPTIONS : "subscribes"
    USERS ||--o{ PAYMENTS : "pays"
    USERS ||--o{ LICENSES : "owns"
    USERS ||--o{ DEVICES : "registers"
    USERS ||--o{ ACTIVATIONS : "initiates"
    USERS ||--o{ AUDIT_LOGS : "triggers"
    USERS ||--o{ SUPPORT_TICKETS : "opens"

    PLANS ||--o{ SUBSCRIPTIONS : "defines"
    PLANS ||--o{ PAYMENTS : "priced_for"
    PLANS ||--o{ LICENSES : "configures"

    SUBSCRIPTIONS ||--o{ PAYMENTS : "settled_by"
    SUBSCRIPTIONS ||--o{ LICENSES : "grants"

    LICENSES ||--o{ DEVICES : "authorizes"
    LICENSES ||--o{ ACTIVATIONS : "records"

    DEVICES ||--o{ ACTIVATIONS : "bound_via"
    DEVICES ||--o{ AUDIT_LOGS : "acts_as"
    DEVICES ||--o{ SUPPORT_TICKETS : "referenced_in"

    SUPPORT_TICKETS ||--o{ SUPPORT_MESSAGES : "contains"

    USERS {
        text id PK
        text email UK
        text password_hash
        text password_salt
        text full_name
        text role "customer | admin"
        text account_status "active | suspended"
        integer email_verified "0 | 1"
        text email_verified_at
        text created_at
        text updated_at
    }

    SESSIONS {
        text id PK
        text user_id FK
        text token_hash UK
        text csrf_secret
        text ip_address
        text user_agent
        text expires_at
        text revoked_at
        text last_seen_at
        text created_at
    }

    PLANS {
        text id PK
        text slug UK
        text name
        text description
        integer price_cents
        text currency
        text billing_interval "monthly | yearly | lifetime"
        integer duration_days
        integer default_max_devices
        text features_json
        integer is_active "0 | 1"
        text created_at
        text updated_at
    }

    SUBSCRIPTIONS {
        text id PK
        text user_id FK
        text plan_id FK
        text payment_provider
        text external_subscription_id UK
        text status "trialing | active | past_due | canceled | expired"
        text current_period_start
        text current_period_end
        integer cancel_at_period_end "0 | 1"
        text created_at
        text updated_at
    }

    PAYMENTS {
        text id PK
        text user_id FK
        text subscription_id FK
        text plan_id FK
        text provider
        text external_event_id UK
        integer amount_cents
        text currency
        text status "pending | succeeded | failed | refunded"
        text metadata_json
        text created_at
    }

    LICENSES {
        text id PK
        text license_key_hash UK
        text license_key_masked
        text user_id FK
        text subscription_id FK
        text plan_id FK
        text status "pending | active | suspended | revoked | expired"
        integer max_devices
        text issued_by FK
        text issued_at
        text expires_at
        text revoked_at
        text revoke_reason
        text notes
        text created_at
        text updated_at
    }

    DEVICES {
        text id PK
        text user_id FK
        text license_id FK
        text device_fingerprint_hash
        text machine_name
        text os_version
        text agent_version
        text cpu_model
        integer ram_total_mb
        text gpu_model
        text last_local_ip
        text agent_secret_hash
        text status "active | deactivated | revoked"
        text first_activated_at
        text last_seen_at
        text deactivated_at
        text created_at
        text updated_at
    }

    ACTIVATIONS {
        text id PK
        text license_id FK
        text device_id FK
        text user_id FK
        text event_type "activate | reactivate | deactivate | revoke | reject"
        text device_fingerprint_hash
        text agent_version
        text ip_address
        text outcome "success | rejected"
        text reason
        text created_at
    }

    AGENT_RELEASES {
        text id PK
        text version UK
        integer semver_major
        integer semver_minor
        integer semver_patch
        text channel "stable | beta"
        text storage_key
        text download_url
        text sha256_checksum
        text signature_base64
        text signature_algorithm
        text min_os_version
        text release_notes
        integer is_mandatory "0 | 1"
        integer is_published "0 | 1"
        text published_at
        text created_by FK
        text created_at
    }

    AUDIT_LOGS {
        text id PK
        text actor_user_id FK
        text actor_type "customer | admin | agent | system"
        text actor_device_id FK
        text action
        text target_type
        text target_id
        text metadata_json
        text ip_address
        text user_agent
        text created_at
    }
```

---

## 3. Required D1 Tables Specification

All timestamps use ISO-8601 UTC text (`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`). All UUID primary keys are generated via `crypto.randomUUID()` in Pages Functions.

### 3.1 `users`
- `id TEXT PRIMARY KEY`
- `email TEXT NOT NULL UNIQUE COLLATE NOCASE`
- `password_hash TEXT NOT NULL` (PBKDF2-HMAC-SHA512 210,000 iterations + HMAC-SHA256 pepper)
- `password_salt TEXT NOT NULL` (16-byte CSPRNG salt)
- `password_algorithm TEXT NOT NULL DEFAULT 'PBKDF2-HMAC-SHA512-210K'`
- `full_name TEXT NOT NULL`
- `role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin'))`
- `account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended'))`
- `email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1))`
- `email_verified_at TEXT`
- `created_at TEXT NOT NULL`
- `updated_at TEXT NOT NULL`
- **Indexes:** `idx_users_role_status (role, account_status)`.

### 3.2 `sessions`
- `id TEXT PRIMARY KEY`
- `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `token_hash TEXT NOT NULL UNIQUE` (SHA-256 of raw `HttpOnly` cookie token)
- `csrf_secret TEXT NOT NULL` (server-bound secret for CSRF verification)
- `ip_address TEXT`
- `user_agent TEXT`
- `expires_at TEXT NOT NULL`
- `revoked_at TEXT`
- `last_seen_at TEXT NOT NULL`
- `created_at TEXT NOT NULL`
- **Indexes:** `idx_sessions_user_active (user_id, revoked_at, expires_at)`.

### 3.3 `plans`
- `id TEXT PRIMARY KEY`
- `slug TEXT NOT NULL UNIQUE`
- `name TEXT NOT NULL`
- `description TEXT NOT NULL DEFAULT ''`
- `price_cents INTEGER NOT NULL CHECK (price_cents >= 0)`
- `price_yearly_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_yearly_cents >= 0)`
- `currency TEXT NOT NULL DEFAULT 'USD'`
- `billing_interval TEXT NOT NULL CHECK (billing_interval IN ('monthly', 'yearly', 'lifetime'))`
- `duration_days INTEGER CHECK (duration_days IS NULL OR duration_days > 0)`
- `default_max_devices INTEGER NOT NULL CHECK (default_max_devices >= 1)`
- `features_json TEXT NOT NULL DEFAULT '[]'`
- `is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))`
- `created_at TEXT NOT NULL`
- `updated_at TEXT NOT NULL`
- **Indexes:** `idx_plans_active (is_active)`.

### 3.4 `subscriptions`
- `id TEXT PRIMARY KEY`
- `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
- `plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE RESTRICT`
- `payment_provider TEXT NOT NULL`
- `external_subscription_id TEXT UNIQUE`
- `status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'expired'))`
- `current_period_start TEXT NOT NULL`
- `current_period_end TEXT`
- `cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1))`
- `created_at TEXT NOT NULL`
- `updated_at TEXT NOT NULL`
- **Indexes:** `idx_subscriptions_user_status (user_id, status)`.

### 3.5 `payments`
- `id TEXT PRIMARY KEY`
- `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
- `subscription_id TEXT REFERENCES subscriptions(id) ON DELETE SET NULL`
- `plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE RESTRICT`
- `provider TEXT NOT NULL`
- `external_event_id TEXT NOT NULL UNIQUE` (webhook idempotency key)
- `amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0)`
- `currency TEXT NOT NULL DEFAULT 'USD'`
- `status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded'))`
- `metadata_json TEXT NOT NULL DEFAULT '{}'`
- `created_at TEXT NOT NULL`
- **Indexes:** `idx_payments_user_created (user_id, created_at DESC)`, `idx_payments_subscription (subscription_id)`.

### 3.6 `licenses`
- `id TEXT PRIMARY KEY`
- `license_key_hash TEXT NOT NULL UNIQUE` (HMAC-SHA256 using Cloudflare encrypted `LICENSE_HMAC_SECRET`; plaintext keys are NEVER stored in D1)
- `license_key_masked TEXT NOT NULL` (e.g., `JIASS-••••-••••-8F3A`)
- `user_id TEXT REFERENCES users(id) ON DELETE SET NULL` (nullable for unassigned admin-generated keys)
- `subscription_id TEXT REFERENCES subscriptions(id) ON DELETE SET NULL`
- `plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE RESTRICT`
- `status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'suspended', 'revoked', 'expired'))`
- `max_devices INTEGER NOT NULL CHECK (max_devices >= 1)`
- `issued_by TEXT REFERENCES users(id) ON DELETE SET NULL`
- `issued_at TEXT NOT NULL`
- `expires_at TEXT`
- `revoked_at TEXT`
- `revoke_reason TEXT`
- `notes TEXT` (Admin-only internal note; never serialized to customer responses)
- `created_at TEXT NOT NULL`
- `updated_at TEXT NOT NULL`
- **Indexes:** `idx_licenses_user_status (user_id, status)`, `idx_licenses_expires (expires_at)`.

### 3.7 `devices`
- `id TEXT PRIMARY KEY`
- `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
- `license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT`
- `device_fingerprint_hash TEXT NOT NULL`
- `machine_name TEXT NOT NULL`
- `os_version TEXT NOT NULL`
- `agent_version TEXT NOT NULL`
- `cpu_model TEXT`
- `ram_total_mb INTEGER`
- `gpu_model TEXT`
- `last_local_ip TEXT`
- `agent_secret_hash TEXT NOT NULL`
- `status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated', 'revoked'))`
- `first_activated_at TEXT NOT NULL`
- `last_seen_at TEXT NOT NULL`
- `deactivated_at TEXT`
- `created_at TEXT NOT NULL`
- `updated_at TEXT NOT NULL`
- **Unique Partial Index:** `CREATE UNIQUE INDEX uq_devices_active_fp ON devices(license_id, device_fingerprint_hash) WHERE status = 'active';`
- **Indexes:** `idx_devices_license_status (license_id, status)`, `idx_devices_user (user_id)`.

### 3.8 `activations`
Immutable activation & deactivation event ledger linked to `licenses`, `devices`, and `users`:
- `id TEXT PRIMARY KEY`
- `license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT`
- `device_id TEXT REFERENCES devices(id) ON DELETE SET NULL`
- `user_id TEXT REFERENCES users(id) ON DELETE SET NULL`
- `event_type TEXT NOT NULL CHECK (event_type IN ('activate', 'reactivate', 'deactivate', 'revoke', 'reject'))`
- `device_fingerprint_hash TEXT NOT NULL`
- `agent_version TEXT`
- `ip_address TEXT`
- `outcome TEXT NOT NULL CHECK (outcome IN ('success', 'rejected'))`
- `reason TEXT`
- `created_at TEXT NOT NULL`
- **Indexes:** `idx_activations_license_created (license_id, created_at DESC)`, `idx_activations_device (device_id, created_at DESC)`.

### 3.9 `agent_releases`
- `id TEXT PRIMARY KEY`
- `version TEXT NOT NULL UNIQUE`
- `semver_major INTEGER NOT NULL`
- `semver_minor INTEGER NOT NULL`
- `semver_patch INTEGER NOT NULL`
- `channel TEXT NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable', 'beta'))`
- `storage_key TEXT`
- `download_url TEXT NOT NULL`
- `sha256_checksum TEXT NOT NULL`
- `signature_base64 TEXT NOT NULL`
- `signature_algorithm TEXT NOT NULL DEFAULT 'Ed25519'`
- `min_os_version TEXT NOT NULL`
- `release_notes TEXT`
- `is_mandatory INTEGER NOT NULL DEFAULT 0 CHECK (is_mandatory IN (0, 1))`
- `is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1))`
- `published_at TEXT`
- `created_by TEXT REFERENCES users(id) ON DELETE SET NULL`
- `created_at TEXT NOT NULL`
- **Indexes:** `idx_releases_published_semver (is_published, channel, semver_major DESC, semver_minor DESC, semver_patch DESC)`.

### 3.10 `audit_logs`
Append-only operational and security trail:
- `id TEXT PRIMARY KEY`
- `actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL`
- `actor_type TEXT NOT NULL CHECK (actor_type IN ('customer', 'admin', 'agent', 'system'))`
- `actor_device_id TEXT REFERENCES devices(id) ON DELETE SET NULL`
- `action TEXT NOT NULL`
- `target_type TEXT NOT NULL`
- `target_id TEXT NOT NULL`
- `metadata_json TEXT NOT NULL DEFAULT '{}'`
- `ip_address TEXT`
- `user_agent TEXT`
- `created_at TEXT NOT NULL`
- **Indexes:** `idx_audit_created_desc (created_at DESC)`, `idx_audit_actor_user (actor_user_id, created_at DESC)`, `idx_audit_action (action, created_at DESC)`.

---

## 4. Supporting Cloudflare Auth & Support Tables

To fulfill all required SaaS Authentication and Support features without external services:

1. **`auth_tokens`:** Stores hashed single-use tokens (`id`, `user_id FK`, `token_type` `'email_verify' | 'password_reset'`, `token_hash UNIQUE`, `expires_at`, `used_at`, `created_at`).
2. **`rate_limits`:** D1 sliding/fixed window counters (`bucket_key TEXT PRIMARY KEY`, `attempt_count INTEGER`, `window_started_at TEXT`, `blocked_until TEXT`).
3. **`support_tickets` & `support_messages`:** Customer support ticket threads (`support_tickets` referencing `users.id` and nullable `devices.id`; `support_messages` referencing `support_tickets.id`).

---

## 5. Local Windows Agent Persistence Schema

Stored locally on the customer's Windows PC under `%ProgramData%\JIASS\Agent\agent.db` (SQLite) with secrets protected by **Windows DPAPI (`LocalMachine`)**:

1. **`local_license_state`:** `device_id`, `license_id`, `masked_key`, `encrypted_device_secret_dpapi`, `signed_lease_jwt`, `lease_expires_at`, `license_expires_at`, `last_verified_at`, `revoked_flag`.
2. **`paired_clients`:** `client_id`, `device_label`, `client_type` (`"mobile" | "laptop" | "host"`), `token_hash`, `created_at`, `last_seen_at`, `last_ip`, `revoked_at`.
3. **`config_backups`:** `backup_id`, `emulator_type` (`"bluestacks" | "msi"`), `instance_id`, `backup_reason`, `file_path`, `sha256`, `metadata_json`, `created_at`, `restored_at`.
4. **`local_audit_events`:** `id`, `client_id`, `actor_ip`, `action`, `target`, `status`, `details_json`, `created_at`.

---

## 6. Open Database Questions

1. **Multi-PC Re-activation Cooldown:** Should re-activating a license on a different PC after deactivation enforce a monthly swap limit tracked via `activations`?
2. **Full License Key Storage:** Confirm whether `licenses` stores `license_key_encrypted` (for dashboard copy-key UX) or only `license_key_hash` + `license_key_masked` (one-time reveal).
3. **Rate Limit Storage Backend:** Confirm starting with D1 `rate_limits` table (zero extra bindings) vs adding Cloudflare KV / Durable Objects if request volume scales significantly.
