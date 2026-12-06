-- Production Commercial & Free Beta Plans Seed (Safe to execute idempotently on production D1).
-- Contains NO fake user data and NO placeholder agent_releases entries.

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
    '2026-12-06T00:00:00.000Z',
    '2026-12-06T00:00:00.000Z'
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
    '2026-12-06T00:00:00.000Z',
    '2026-12-06T00:00:00.000Z'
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
    '2026-12-06T00:00:00.000Z',
    '2026-12-06T00:00:00.000Z'
  );
