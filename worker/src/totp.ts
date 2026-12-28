import { sha256Hex, timingSafeEqual } from './crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLength = 20): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function decodeBase32(input: string): Uint8Array | null {
  const cleaned = input.toUpperCase().replace(/[\s=-]+/g, '');
  if (!cleaned) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export async function generateTotpCode(
  base32Secret: string,
  epochSeconds: number = Math.floor(Date.now() / 1000),
  period = 30
): Promise<string | null> {
  const secretBytes = decodeBase32(base32Secret);
  if (!secretBytes || secretBytes.length < 10) return null;

  const counter = Math.floor(epochSeconds / period);
  const counterBytes = new Uint8Array(8);
  let tmp = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = tmp & 0xff;
    tmp = Math.floor(tmp / 256);
  }

  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes));
  const offset = mac[mac.length - 1] & 0x0f;
  const binary =
    ((mac[offset] & 0x7f) << 24) |
    ((mac[offset + 1] & 0xff) << 16) |
    ((mac[offset + 2] & 0xff) << 8) |
    (mac[offset + 3] & 0xff);
  const otp = binary % 1_000_000;
  return String(otp).padStart(6, '0');
}

export async function verifyTotpCode(
  base32Secret: string,
  suppliedCode: string,
  epochSeconds: number = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  const normalized = suppliedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;

  // Allow +/- 1 time step (30s) for minor clock drift
  for (const offset of [-30, 0, 30]) {
    const candidate = await generateTotpCode(base32Secret, epochSeconds + offset);
    if (candidate && timingSafeEqual(candidate, normalized)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(secret: string, issuer = 'BNPay', account = 'admin'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

export async function generateRecoveryCodes(count = 8): Promise<{ plain: string[]; hashes: string[] }> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const rnd = new Uint8Array(8);
    crypto.getRandomValues(rnd);
    let code = '';
    for (let j = 0; j < 8; j++) {
      if (j === 4) code += '-';
      code += alphabet[rnd[j] % alphabet.length];
    }
    plain.push(code);
    hashes.push(await sha256Hex(normalizeRecoveryCode(code)));
  }
  return { plain, hashes };
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function consumeRecoveryCode(
  supplied: string,
  storedHashes: string[]
): Promise<{ matched: boolean; remaining: string[] }> {
  const norm = normalizeRecoveryCode(supplied);
  if (norm.length !== 8) return { matched: false, remaining: storedHashes };
  const targetHash = await sha256Hex(norm);
  let matchedIdx = -1;
  for (let i = 0; i < storedHashes.length; i++) {
    if (timingSafeEqual(storedHashes[i], targetHash)) {
      matchedIdx = i;
      break;
    }
  }
  if (matchedIdx === -1) return { matched: false, remaining: storedHashes };
  return {
    matched: true,
    remaining: storedHashes.filter((_, idx) => idx !== matchedIdx),
  };
}
