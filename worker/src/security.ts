import { generateId, nowSec } from './crypto';

/** D1-backed durable rate limiter (safe across stateless Cloudflare Workers edge isolates). */
export async function checkRateLimit(
  db: D1Database,
  bucket: string,
  maxRequests: number,
  windowSeconds: number
): Promise<boolean> {
  const now = nowSec();
  const existing = await db
    .prepare('SELECT count, window_start FROM rate_limits WHERE bucket = ?')
    .bind(bucket)
    .first<{ count: number; window_start: number }>();

  if (!existing || now - existing.window_start >= windowSeconds) {
    await db
      .prepare(
        'INSERT INTO rate_limits (bucket, count, window_start) VALUES (?, 1, ?) ON CONFLICT(bucket) DO UPDATE SET count = 1, window_start = excluded.window_start'
      )
      .bind(bucket, now)
      .run();
    return true;
  }

  if (existing.count >= maxRequests) {
    return false;
  }

  await db
    .prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket = ?')
    .bind(bucket)
    .run();
  return true;
}

export function isSafeHttpOrHttpsUrl(raw: string | null | undefined, requireHttps = true): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (requireHttps && parsed.protocol !== 'https:') return false;
    if (!requireHttps && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return true;
  } catch {
    return false;
  }
}

export function isSafeWebhookUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isAllowedRedirectUrl(rawUrl: string, allowedDomainsCsv: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const allowed = allowedDomainsCsv
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.length === 0) return false;
    const host = parsed.hostname.toLowerCase();
    return allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export async function writeAuditLog(
  db: D1Database,
  actor: string,
  action: string,
  targetType: string,
  targetId: string,
  detail: Record<string, unknown> = {}
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO audit_logs (id, actor, action, target_type, target_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(generateId('aud'), actor, action, targetType, targetId, JSON.stringify(detail), nowSec())
    .run();
}
