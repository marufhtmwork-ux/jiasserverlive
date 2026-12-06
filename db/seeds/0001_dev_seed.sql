-- Development Seed Data ONLY (Never apply demo seeds to production).
-- Contains NO hardcoded administrator credentials; create admin accounts via scripts/bootstrap-admin.mjs.

INSERT OR IGNORE INTO plans (
  id, slug, name, description, price_cents, price_yearly_cents, currency,
  billing_interval, duration_days, default_max_devices, features_json, is_active, created_at, updated_at
) VALUES
  (
    'plan_basic',
    'basic',
    'Basic',
    'Essential emulator optimization and local control for single-rig players.',
    900,
    8400,
    'USD',
    'monthly',
    30,
    1,
    '["1 Windows PC license binding","BlueStacks & MSI App Player detection","LAN control via mobile & laptop browser","Balanced & Performance safe profiles","Pre-change config backup & restore"]',
    1,
    '2026-12-03T00:00:00.000Z',
    '2026-12-03T00:00:00.000Z'
  ),
  (
    'plan_pro',
    'pro',
    'Pro',
    'Built for competitive gamers running multi-instance setups across multiple PCs.',
    1900,
    18000,
    'USD',
    'monthly',
    30,
    3,
    '["Up to 3 Windows PCs bound","All Basic features + Gaming 120+ FPS profiles","Real-time CPU, RAM & GPU telemetry charts","Custom safe FPS, resolution & CPU/RAM tuning","Priority support ticket queue"]',
    1,
    '2026-12-03T00:00:00.000Z',
    '2026-12-03T00:00:00.000Z'
  ),
  (
    'plan_premium',
    'premium',
    'Premium',
    'High-capacity licensing for esports teams, studios, and emulator power operators.',
    3900,
    37200,
    'USD',
    'monthly',
    30,
    10,
    '["Up to 10 Windows PCs bound","Full fleet license & device revocation controls","Early access to Beta Windows Agent releases","Extended configuration snapshot retention","Dedicated priority onboarding support"]',
    1,
    '2026-12-03T00:00:00.000Z',
    '2026-12-03T00:00:00.000Z'
  );

INSERT OR IGNORE INTO agent_releases (
  id, version, semver_major, semver_minor, semver_patch, channel, file_name, file_size_mb,
  storage_key, download_url, sha256_checksum, signature_base64, signature_algorithm,
  min_os_version, release_notes, is_mandatory, is_published, published_at, created_by, created_at
) VALUES
  (
    'rel_dev_placeholder_01',
    '1.0.0-preview',
    1,
    0,
    0,
    'stable',
    'JiassEmulatorOptimizerSetup-1.0.0-x64.exe',
    42.6,
    NULL,
    'https://jiasserver.pages.dev/downloads/pending-phase-7',
    'demo_placeholder_sha256_computed_at_phase_7_signing',
    'demo_placeholder_ed25519_signature',
    'Ed25519',
    'Windows 10 21H2 (x64)',
    'Development metadata placeholder. Actual Windows Agent binary & signature are produced in Phases 3 and 7.',
    0,
    1,
    '2026-12-03T00:00:00.000Z',
    NULL,
    '2026-12-03T00:00:00.000Z'
  );
