export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  APP_NAME?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

export type PaymentMethod = 'bkash' | 'nagad';
export type OrderStatus = 'pending' | 'submitted' | 'paid' | 'review' | 'expired' | 'cancelled';

export interface SettingsRow {
  id: number;
  business_name: string;
  logo_url: string | null;
  bkash_number: string;
  bkash_type: string;
  nagad_number: string;
  nagad_type: string;
  order_expiry_minutes: number;
  sms_window_before_minutes: number;
  updated_at: number;
}

export interface ProjectRow {
  id: string;
  name: string;
  brand_name: string | null;
  logo_url: string | null;
  api_key_prefix: string;
  api_key_hash: string;
  webhook_url: string | null;
  webhook_secret: string | null;
  allowed_redirect_domains: string;
  default_redirect_url?: string | null;
  bkash_enabled?: number;
  nagad_enabled?: number;
  enabled: number;
  created_at: number;
  updated_at: number;
}

export interface OrderRow {
  id: string;
  project_id: string;
  external_ref: string | null;
  amount_poisha: number;
  method: PaymentMethod | null;
  status: OrderStatus;
  trx_id: string | null;
  customer_phone: string | null;
  redirect_url: string | null;
  metadata_json: string;
  review_reason: string | null;
  expires_at: number;
  paid_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface DeviceRow {
  id: string;
  name: string;
  key_prefix: string;
  hmac_secret: string;
  revoked: number;
  last_seen_at: number | null;
  last_sms_at: number | null;
  created_at: number;
}

export interface PaymentRow {
  id: string;
  method: PaymentMethod;
  trx_id: string;
  amount_poisha: number;
  sender: string;
  raw_sms: string;
  device_id: string | null;
  sms_timestamp: number;
  received_at: number;
  order_id: string | null;
  status: 'unmatched' | 'matched' | 'review' | 'ignored';
  parse_note: string | null;
}

export interface SmsParserRuleRow {
  id: string;
  method: PaymentMethod;
  name: string;
  sender_pattern: string;
  body_regex: string;
  amount_group: number;
  trx_id_group: number;
  reject_keywords: string;
  enabled: number;
  notes: string | null;
  updated_at: number;
}

export interface WebhookLogRow {
  id: string;
  order_id: string;
  project_id: string;
  event: string;
  url: string;
  payload_json: string;
  status_code: number | null;
  response_body: string | null;
  attempts: number;
  next_retry_at: number | null;
  delivered: number;
  created_at: number;
  updated_at: number;
}

export interface AdminSecurityRow {
  id: number;
  totp_enabled: number;
  totp_secret: string | null;
  pending_totp_secret: string | null;
  recovery_hashes_json: string;
  updated_at: number;
}
