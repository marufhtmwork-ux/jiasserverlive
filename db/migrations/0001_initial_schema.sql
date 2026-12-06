-- Migration: 0001_initial_schema.sql
-- Target: Cloudflare D1 (SQLite)
-- Enforces strict foreign keys, check constraints, unique partial indexes, and parameterized lookup indexes.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_algorithm TEXT NOT NULL DEFAULT 'PBKDF2-HMAC-SHA512-210K',
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  email_verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_role_status
  ON users (role, account_status);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_secret TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON sessions (user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_type TEXT NOT NULL CHECK (token_type IN ('email_verify', 'password_reset')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_type
  ON auth_tokens (user_id, token_type, used_at, expires_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  window_started_at TEXT NOT NULL,
  blocked_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  price_yearly_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_yearly_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  billing_interval TEXT NOT NULL CHECK (billing_interval IN ('monthly', 'yearly', 'lifetime')),
  duration_days INTEGER CHECK (duration_days IS NULL OR duration_days > 0),
  default_max_devices INTEGER NOT NULL CHECK (default_max_devices >= 1),
  features_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_plans_active
  ON plans (is_active);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  payment_provider TEXT NOT NULL,
  external_subscription_id TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  current_period_start TEXT NOT NULL,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  FOREIGN KEY (plan_id) REFERENCES plans (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status
  ON subscriptions (user_id, status);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  subscription_id TEXT,
  plan_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL UNIQUE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL,
  FOREIGN KEY (plan_id) REFERENCES plans (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_payments_user_created
  ON payments (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_subscription
  ON payments (subscription_id);

CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  license_key_hash TEXT NOT NULL UNIQUE,
  license_key_masked TEXT NOT NULL,
  user_id TEXT,
  subscription_id TEXT,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'suspended', 'revoked', 'expired')),
  max_devices INTEGER NOT NULL CHECK (max_devices >= 1),
  issued_by TEXT,
  issued_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  revoke_reason TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL,
  FOREIGN KEY (plan_id) REFERENCES plans (id) ON DELETE RESTRICT,
  FOREIGN KEY (issued_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_licenses_user_status
  ON licenses (user_id, status);

CREATE INDEX IF NOT EXISTS idx_licenses_expires
  ON licenses (expires_at);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  license_id TEXT NOT NULL,
  device_fingerprint_hash TEXT NOT NULL,
  machine_name TEXT NOT NULL,
  os_version TEXT NOT NULL,
  agent_version TEXT NOT NULL,
  cpu_model TEXT,
  ram_total_mb INTEGER CHECK (ram_total_mb IS NULL OR ram_total_mb > 0),
  gpu_model TEXT,
  last_local_ip TEXT,
  agent_secret_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated', 'revoked')),
  first_activated_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  deactivated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  FOREIGN KEY (license_id) REFERENCES licenses (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_devices_active_fp
  ON devices (license_id, device_fingerprint_hash)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_devices_license_status
  ON devices (license_id, status);

CREATE INDEX IF NOT EXISTS idx_devices_user
  ON devices (user_id, status);

CREATE TABLE IF NOT EXISTS activations (
  id TEXT PRIMARY KEY,
  license_id TEXT NOT NULL,
  device_id TEXT,
  user_id TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN ('activate', 'reactivate', 'deactivate', 'revoke', 'reject')),
  device_fingerprint_hash TEXT NOT NULL,
  agent_version TEXT,
  ip_address TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'rejected')),
  reason TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (license_id) REFERENCES licenses (id) ON DELETE RESTRICT,
  FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE SET NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_activations_license_created
  ON activations (license_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activations_device
  ON activations (device_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_releases (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL UNIQUE,
  semver_major INTEGER NOT NULL CHECK (semver_major >= 0),
  semver_minor INTEGER NOT NULL CHECK (semver_minor >= 0),
  semver_patch INTEGER NOT NULL CHECK (semver_patch >= 0),
  channel TEXT NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable', 'beta')),
  file_name TEXT NOT NULL,
  file_size_mb REAL NOT NULL DEFAULT 0,
  storage_key TEXT,
  download_url TEXT NOT NULL,
  sha256_checksum TEXT NOT NULL,
  signature_base64 TEXT NOT NULL,
  signature_algorithm TEXT NOT NULL DEFAULT 'Ed25519',
  min_os_version TEXT NOT NULL,
  release_notes TEXT,
  is_mandatory INTEGER NOT NULL DEFAULT 0 CHECK (is_mandatory IN (0, 1)),
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  published_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_releases_published_semver
  ON agent_releases (is_published, channel, semver_major DESC, semver_minor DESC, semver_patch DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer', 'admin', 'agent', 'system')),
  actor_device_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL,
  FOREIGN KEY (actor_device_id) REFERENCES devices (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created_desc
  ON audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_actor_user
  ON audit_logs (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_action
  ON audit_logs (action, created_at DESC);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_id TEXT,
  subject TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('licensing', 'agent', 'emulator', 'billing', 'other')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
  assigned_admin_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_admin_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_tickets_user_status
  ON support_tickets (user_id, status);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'admin')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (ticket_id) REFERENCES support_tickets (id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_messages_ticket_created
  ON support_messages (ticket_id, created_at);
