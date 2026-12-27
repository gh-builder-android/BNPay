-- BNPay initial schema (Cloudflare D1 / SQLite)
-- All monetary amounts are stored as integer poisha (1 BDT = 100 poisha).

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  business_name TEXT NOT NULL DEFAULT 'BNPay Merchant',
  logo_url TEXT,
  bkash_number TEXT NOT NULL DEFAULT '',
  bkash_type TEXT NOT NULL DEFAULT 'Personal',
  nagad_number TEXT NOT NULL DEFAULT '',
  nagad_type TEXT NOT NULL DEFAULT 'Personal',
  order_expiry_minutes INTEGER NOT NULL DEFAULT 30,
  sms_window_before_minutes INTEGER NOT NULL DEFAULT 15,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO settings (
  id, business_name, logo_url, bkash_number, bkash_type, nagad_number, nagad_type,
  order_expiry_minutes, sms_window_before_minutes, updated_at
) VALUES (
  1, 'BNPay Merchant', NULL, '', 'Personal', '', 'Personal', 30, 15, strftime('%s', 'now')
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand_name TEXT,
  logo_url TEXT,
  api_key_prefix TEXT NOT NULL,
  api_key_hash TEXT NOT NULL UNIQUE,
  webhook_url TEXT,
  webhook_secret TEXT,
  allowed_redirect_domains TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  external_ref TEXT,
  amount_poisha INTEGER NOT NULL CHECK (amount_poisha > 0),
  method TEXT CHECK (method IN ('bkash', 'nagad') OR method IS NULL),
  status TEXT NOT NULL CHECK (status IN ('pending', 'submitted', 'paid', 'review', 'expired', 'cancelled')) DEFAULT 'pending',
  trx_id TEXT,
  customer_phone TEXT,
  redirect_url TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  review_reason TEXT,
  expires_at INTEGER NOT NULL,
  paid_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE INDEX IF NOT EXISTS idx_orders_project_status ON orders(project_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_trx_id ON orders(trx_id);
CREATE INDEX IF NOT EXISTS idx_orders_expires_at ON orders(expires_at);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  hmac_secret TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER,
  last_sms_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  method TEXT NOT NULL CHECK (method IN ('bkash', 'nagad')),
  trx_id TEXT NOT NULL,
  amount_poisha INTEGER NOT NULL CHECK (amount_poisha > 0),
  sender TEXT NOT NULL,
  raw_sms TEXT NOT NULL,
  device_id TEXT,
  sms_timestamp INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  order_id TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('unmatched', 'matched', 'review', 'ignored')) DEFAULT 'unmatched',
  parse_note TEXT,
  UNIQUE(method, trx_id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (device_id) REFERENCES devices(id)
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_received_at ON payments(received_at DESC);

CREATE TABLE IF NOT EXISTS webhook_logs (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  event TEXT NOT NULL,
  url TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status_code INTEGER,
  response_body TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER,
  delivered INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_logs_retry ON webhook_logs(delivered, next_retry_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- Configurable SMS parser rules.
-- IMPORTANT: Per blueprint section 0, update/confirm these rules with real masked bKash & NAGAD
-- incoming SMS samples from the owner via Admin Panel or a new migration.
CREATE TABLE IF NOT EXISTS sms_parser_rules (
  id TEXT PRIMARY KEY,
  method TEXT NOT NULL CHECK (method IN ('bkash', 'nagad')),
  name TEXT NOT NULL,
  sender_pattern TEXT NOT NULL,
  body_regex TEXT NOT NULL,
  amount_group INTEGER NOT NULL DEFAULT 1,
  trx_id_group INTEGER NOT NULL DEFAULT 2,
  reject_keywords TEXT NOT NULL DEFAULT 'cash out,sent,otp,pin,code,verification,balance check',
  enabled INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO sms_parser_rules (
  id, method, name, sender_pattern, body_regex, amount_group, trx_id_group, reject_keywords, enabled, notes, updated_at
) VALUES
(
  'rule_bkash_default',
  'bkash',
  'bKash Incoming (Draft - Verify with real sample)',
  '^bkash$',
  '(?:received|cash\s*in).*?Tk\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?).*?TrxID\s*[:\-]?\s*([A-Z0-9]{6,16})',
  1, 2,
  'cash out,you have sent,payment of tk,otp,pin,verification,recharge',
  1,
  'Replace/tune after checking owner''s real masked bKash received SMS sample.',
  strftime('%s', 'now')
),
(
  'rule_nagad_default',
  'nagad',
  'NAGAD Incoming (Draft - Verify with real sample)',
  '^nagad$',
  '(?:received|cash\s*in).*?Tk\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?).*?TxnID\s*[:\-]?\s*([A-Z0-9]{6,16})',
  1, 2,
  'cash out,sent,payment,otp,pin,verification,recharge',
  1,
  'Replace/tune after checking owner''s real masked NAGAD received SMS sample.',
  strftime('%s', 'now')
);
