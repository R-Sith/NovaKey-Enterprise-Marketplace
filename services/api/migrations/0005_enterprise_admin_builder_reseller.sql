-- Stage 8–11: Enterprise Admin, Security Center Notifications,
-- Website Builder Versions & Sandboxed Themes, and Reseller API Keys.
-- Uses dedicated table names to avoid colliding with 0001_initial_schema.sql.

CREATE TABLE IF NOT EXISTS builder_theme_versions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  config_json TEXT NOT NULL,
  custom_css TEXT NOT NULL DEFAULT '',
  custom_html TEXT NOT NULL DEFAULT '',
  custom_js TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  published_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_builder_theme_versions_status ON builder_theme_versions(status, version_number DESC);

CREATE TABLE IF NOT EXISTS reseller_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
  tier TEXT NOT NULL DEFAULT 'STANDARD' CHECK (tier IN ('STANDARD', 'SILVER', 'GOLD', 'ENTERPRISE')),
  discount_bps INTEGER NOT NULL DEFAULT 500 CHECK (discount_bps >= 0 AND discount_bps <= 4000),
  commission_bps INTEGER NOT NULL DEFAULT 300 CHECK (commission_bps >= 0 AND commission_bps <= 2500),
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reseller_accounts_status ON reseller_accounts(status);

CREATE TABLE IF NOT EXISTS reseller_account_api_keys (
  id TEXT PRIMARY KEY,
  reseller_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  label TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (reseller_id) REFERENCES reseller_accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reseller_account_api_keys_user ON reseller_account_api_keys(user_id);

CREATE TABLE IF NOT EXISTS security_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  sent_by TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_security_notifications_user ON security_notifications(user_id, created_at DESC);
