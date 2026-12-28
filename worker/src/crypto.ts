const encoder = new TextEncoder();

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function randomHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function generateId(prefix: string, byteLength = 12): string {
  return `${prefix}_${randomHex(byteLength)}`;
}

export function generateOrderId(): string {
  // 192-bit entropy, unguessable URL-safe identifier
  return `ord_${randomHex(16)}`;
}

export function generateApiKey(): { fullKey: string; prefix: string } {
  const secret = randomHex(24);
  const fullKey = `bnp_live_${secret}`;
  return { fullKey, prefix: fullKey.slice(0, 14) };
}

export function generateDeviceSecret(): { secret: string; prefix: string } {
  const secret = `bnd_${randomHex(24)}`;
  return { secret, prefix: secret.slice(0, 10) };
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

export const MAX_CLOCK_SKEW_SECONDS = 300; // +/- 5 minutes

export async function verifyDeviceHmac(
  secret: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  rawBody: string,
  nowEpochSec: number = nowSec()
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: 'missing_signature_headers' };
  }
  if (!/^\d{9,12}$/.test(timestampHeader)) {
    return { ok: false, reason: 'invalid_timestamp' };
  }
  const ts = Number(timestampHeader);
  if (Math.abs(nowEpochSec - ts) > MAX_CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: 'stale_timestamp' };
  }
  const canonical = `${timestampHeader}\n${rawBody}`;
  const expected = await hmacSha256Hex(secret, canonical);
  const supplied = signatureHeader.trim().toLowerCase().replace(/^sha256=/, '');
  if (!timingSafeEqual(expected, supplied)) {
    return { ok: false, reason: 'invalid_signature' };
  }
  return { ok: true };
}

export interface SessionPayload {
  sub: 'admin';
  scope?: 'admin' | '2fa_pending';
  iat: number;
  exp: number;
}

function toBase64Url(str: string): string {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): string {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  return atob(padded);
}

export async function signSessionToken(
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 7,
  scope: 'admin' | '2fa_pending' = 'admin'
): Promise<string> {
  const iat = nowSec();
  const payload: SessionPayload = { sub: 'admin', scope, iat, exp: iat + ttlSeconds };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const sig = await hmacSha256Hex(secret, encodedPayload);
  return `${encodedPayload}.${sig}`;
}

export async function verifySessionToken(
  secret: string,
  token: string | undefined,
  requiredScope: 'admin' | '2fa_pending' = 'admin'
): Promise<SessionPayload | null> {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;
  const expected = await hmacSha256Hex(secret, encodedPayload);
  if (!timingSafeEqual(expected, sig.toLowerCase())) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload)) as SessionPayload;
    if (parsed.sub !== 'admin' || typeof parsed.exp !== 'number') return null;
    const tokenScope = parsed.scope ?? 'admin';
    if (tokenScope !== requiredScope) return null;
    if (parsed.exp < nowSec()) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Convert decimal BDT string (e.g. "1250.50" or "1,000") to integer poisha safely. */
export function parseAmountToPoisha(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [wholeStr, fracStr = ''] = cleaned.split('.');
  const whole = Number(wholeStr);
  const frac = Number(fracStr.padEnd(2, '0'));
  const total = whole * 100 + frac;
  if (!Number.isSafeInteger(total) || total <= 0) return null;
  return total;
}

export function normalizeTrxId(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}
