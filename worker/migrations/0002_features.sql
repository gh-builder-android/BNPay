-- BNPay v2 upgrade migration:
-- 1. Per-project bKash/Nagad toggles and default_redirect_url
-- 2. Admin-only TOTP 2FA & single-use hashed recovery codes (never blocks SMS forwarder)

ALTER TABLE projects ADD COLUMN bkash_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE projects ADD COLUMN nagad_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE projects ADD COLUMN default_redirect_url TEXT;

CREATE TABLE IF NOT EXISTS admin_security (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_secret TEXT,
  pending_totp_secret TEXT,
  recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO admin_security (id, totp_enabled, recovery_hashes_json, updated_at)
VALUES (1, 0, '[]', strftime('%s', 'now'));
