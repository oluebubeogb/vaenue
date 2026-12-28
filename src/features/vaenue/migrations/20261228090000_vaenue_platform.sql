-- Vaenue platform: products, permanent venue slugs, runtime feature switches, usage metering,
-- custom domains, developer API keys, webhooks and audit logs. Twin: migrations/sqlite/046_vaenue_platform.sql

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  canonical_host TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO products (id, name, role, canonical_host) VALUES
  ('org', 'Vaenue.org', 'Core platform: venues, sessions, members and discovery', 'vaenue.org'),
  ('com', 'Vaenue.com', 'Commercial channel: pricing, subscriptions, billing and upgrades', 'vaenue.com')
ON CONFLICT (id) DO NOTHING;

-- Permanent Vaenue.org slug per venue. It never changes with the display name.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS permanent_slug TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
UPDATE venues SET tenant_id = owner_user_id WHERE tenant_id IS NULL;
UPDATE venues SET permanent_slug = lower(slug) WHERE permanent_slug IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_venues_permanent_slug ON venues (lower(permanent_slug)) WHERE permanent_slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_venues_tenant ON venues (tenant_id);

CREATE TABLE IF NOT EXISTS venue_slug_tombstones (
  slug TEXT PRIMARY KEY,
  venue_id INTEGER,
  released_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS features (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'general',
  default_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  config TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feature_overrides (
  id BIGSERIAL PRIMARY KEY,
  feature_key TEXT NOT NULL REFERENCES features(key) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope IN ('global','product','plan','account','venue','user')),
  scope_id TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN,
  config TEXT,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (feature_key, scope, scope_id, product)
);
CREATE INDEX IF NOT EXISTS idx_feature_overrides_key ON feature_overrides (feature_key);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS usage_records (
  id BIGSERIAL PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  venue_id INTEGER REFERENCES venues(id) ON DELETE SET NULL,
  session_code TEXT,
  kind TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL CHECK (quantity >= 0),
  unit TEXT NOT NULL,
  billable BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'server',
  metadata TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_usage_records_user ON usage_records (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_records_session ON usage_records (session_code);

CREATE TABLE IF NOT EXISTS usage_ledger (
  id BIGSERIAL PRIMARY KEY,
  record_id BIGINT REFERENCES usage_records(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  delta DOUBLE PRECISION NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_usage_ledger_user ON usage_ledger (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS custom_domains (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  domain TEXT NOT NULL UNIQUE,
  venue_path TEXT NOT NULL DEFAULT '/',
  status TEXT NOT NULL DEFAULT 'pending_setup'
    CHECK (status IN ('pending_setup','awaiting_verification','verified','provisioning_certificate','active','suspended','dns_misconfigured','certificate_error','removed')),
  verification_token TEXT NOT NULL,
  verified_at TIMESTAMPTZ,
  ssl_status TEXT NOT NULL DEFAULT 'none' CHECK (ssl_status IN ('none','pending','ready','error')),
  entitlement_status TEXT NOT NULL DEFAULT 'active' CHECK (entitlement_status IN ('active','grace','suspended')),
  last_error TEXT,
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_custom_domains_user ON custom_domains (user_id);
CREATE INDEX IF NOT EXISTS idx_custom_domains_venue ON custom_domains (venue_id);

CREATE TABLE IF NOT EXISTS domain_mappings (
  id BIGSERIAL PRIMARY KEY,
  domain_id BIGINT NOT NULL REFERENCES custom_domains(id) ON DELETE CASCADE,
  hostname TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '/',
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_domain_mappings_active ON domain_mappings (hostname, lower(path)) WHERE active;
CREATE INDEX IF NOT EXISTS idx_domain_mappings_venue ON domain_mappings (venue_id);

CREATE TABLE IF NOT EXISTS api_keys (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL UNIQUE,
  hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT '',
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id BIGSERIAL PRIMARY KEY,
  endpoint_id BIGINT NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','delivered','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  response_status INTEGER,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due ON webhook_deliveries (status, next_attempt_at);
