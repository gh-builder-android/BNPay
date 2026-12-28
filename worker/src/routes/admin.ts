import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import {
  generateApiKey,
  generateDeviceSecret,
  generateId,
  nowSec,
  randomHex,
  sha256Hex,
  signSessionToken,
  timingSafeEqual,
  verifySessionToken,
} from '../crypto';
import { getSettings } from '../matching';
import { parseIncomingSms } from '../parser';
import {
  checkRateLimit,
  isAllowedRedirectUrl,
  isSafeHttpOrHttpsUrl,
  isSafeWebhookUrl,
  writeAuditLog,
} from '../security';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  generateBase32Secret,
  generateRecoveryCodes,
  verifyTotpCode,
} from '../totp';
import { deliverWebhookById, enqueueOrderPaidWebhook } from '../webhooks';
import type { AdminSecurityRow, Env, OrderRow, ProjectRow, SmsParserRuleRow } from '../types';

export const adminRoutes = new Hono<{ Bindings: Env }>();

const SESSION_COOKIE = 'bnpay_admin_session';

function extractToken(c: { req: { header: (n: string) => string | undefined }; }, cookieVal: string | undefined): string | undefined {
  const auth = c.req.header('Authorization') ?? '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return cookieVal;
}

const BD_OFFSET_SEC = 6 * 3600; // Asia/Dhaka UTC+6

function parseRecoveryHashes(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function getAdminSecurity(db: D1Database): Promise<AdminSecurityRow | null> {
  return db.prepare('SELECT * FROM admin_security WHERE id = 1').first<AdminSecurityRow>();
}

function issueSessionCookie(c: Parameters<typeof setCookie>[0], token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}

adminRoutes.post('/login', async (c) => {
  const adminPassword = c.env.ADMIN_PASSWORD;
  const sessionSecret = c.env.SESSION_SECRET;
  if (!adminPassword || !sessionSecret) {
    return c.json({ error: 'server_secrets_not_configured' }, 503);
  }

  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
  const allowed = await checkRateLimit(c.env.DB, `admin_login:${ip}`, 8, 900);
  if (!allowed) {
    return c.json({ error: 'too_many_login_attempts' }, 429);
  }

  let body: { password?: unknown };
  try {
    body = await c.req.json<{ password?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const suppliedHash = await sha256Hex(password);
  const expectedHash = await sha256Hex(adminPassword);
  if (!password || !timingSafeEqual(suppliedHash, expectedHash)) {
    return c.json({ error: 'invalid_credentials' }, 401);
  }

  const security = await getAdminSecurity(c.env.DB).catch(() => null);
  const totpEnabled = security?.totp_enabled === 1 && Boolean(security.totp_secret);

  if (totpEnabled) {
    const tempToken = await signSessionToken(sessionSecret, 300, '2fa_pending');
    return c.json({
      ok: true,
      requires_2fa: true,
      temp_token: tempToken,
      totp_enabled: true,
    });
  }

  const token = await signSessionToken(sessionSecret, 60 * 60 * 24 * 7, 'admin');
  issueSessionCookie(c, token);

  await writeAuditLog(c.env.DB, 'admin', 'login', 'session', 'admin', { ip, totp: false });
  return c.json({
    ok: true,
    token,
    requires_2fa: false,
    totp_enabled: false,
    recommend_2fa: true,
  });
});

adminRoutes.post('/login/verify-2fa', async (c) => {
  const sessionSecret = c.env.SESSION_SECRET;
  if (!sessionSecret) {
    return c.json({ error: 'server_secrets_not_configured' }, 503);
  }

  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
  const allowed = await checkRateLimit(c.env.DB, `admin_2fa:${ip}`, 10, 600);
  if (!allowed) {
    return c.json({ error: 'too_many_2fa_attempts' }, 429);
  }

  let body: { temp_token?: unknown; code?: unknown; recovery_code?: unknown };
  try {
    body = await c.req.json<{ temp_token?: unknown; code?: unknown; recovery_code?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const tempToken = typeof body.temp_token === 'string' ? body.temp_token.trim() : '';
  const pendingPayload = await verifySessionToken(sessionSecret, tempToken, '2fa_pending');
  if (!pendingPayload) {
    return c.json({ error: 'invalid_or_expired_2fa_session' }, 401);
  }

  const security = await getAdminSecurity(c.env.DB);
  if (!security || security.totp_enabled !== 1 || !security.totp_secret) {
    return c.json({ error: 'two_factor_not_enabled' }, 400);
  }

  const otpCode = typeof body.code === 'string' ? body.code.trim() : '';
  const recoveryCode = typeof body.recovery_code === 'string' ? body.recovery_code.trim() : '';

  let verified = false;
  let usedRecovery = false;

  if (otpCode) {
    verified = await verifyTotpCode(security.totp_secret, otpCode);
  } else if (recoveryCode) {
    const hashes = parseRecoveryHashes(security.recovery_hashes_json);
    const consumed = await consumeRecoveryCode(recoveryCode, hashes);
    if (consumed.matched) {
      verified = true;
      usedRecovery = true;
      await c.env.DB
        .prepare('UPDATE admin_security SET recovery_hashes_json = ?, updated_at = ? WHERE id = 1')
        .bind(JSON.stringify(consumed.remaining), nowSec())
        .run();
    }
  } else {
    return c.json({ error: 'code_required' }, 400);
  }

  if (!verified) {
    return c.json({ error: 'invalid_2fa_code' }, 401);
  }

  const token = await signSessionToken(sessionSecret, 60 * 60 * 24 * 7, 'admin');
  issueSessionCookie(c, token);

  await writeAuditLog(c.env.DB, 'admin', 'login', 'session', 'admin', {
    ip,
    totp: !usedRecovery,
    recovery_code: usedRecovery,
  });

  const remainingCodes = usedRecovery
    ? parseRecoveryHashes((await getAdminSecurity(c.env.DB))?.recovery_hashes_json).length
    : parseRecoveryHashes(security.recovery_hashes_json).length;

  return c.json({
    ok: true,
    token,
    totp_enabled: true,
    used_recovery_code: usedRecovery,
    recovery_codes_remaining: remainingCodes,
  });
});

adminRoutes.post('/logout', async (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

// Require authenticated full admin session for all remaining /admin/* routes
adminRoutes.use('*', async (c, next) => {
  const path = c.req.path;
  if (path.endsWith('/login') || path.endsWith('/login/verify-2fa') || path.endsWith('/logout')) {
    return next();
  }
  const sessionSecret = c.env.SESSION_SECRET;
  if (!sessionSecret) {
    return c.json({ error: 'server_secrets_not_configured' }, 503);
  }

  const cookieToken = getCookie(c, SESSION_COOKIE);
  const authHeader = c.req.header('Authorization');
  const token = extractToken(c, cookieToken);
  const payload = await verifySessionToken(sessionSecret, token, 'admin');
  if (!payload) {
    return c.json({ error: 'unauthorized' }, 401);
  }

  // CSRF defense for cookie-authenticated mutations
  const method = c.req.method;
  if (!authHeader && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const origin = c.req.header('Origin');
    const reqOrigin = new URL(c.req.url).origin;
    if (origin && origin !== reqOrigin) {
      return c.json({ error: 'csrf_origin_mismatch' }, 403);
    }
  }

  await next();
});

adminRoutes.get('/2fa/status', async (c) => {
  const security = await getAdminSecurity(c.env.DB).catch(() => null);
  const enabled = security?.totp_enabled === 1 && Boolean(security.totp_secret);
  return c.json({
    totp_enabled: enabled,
    has_pending_setup: Boolean(security?.pending_totp_secret),
    recovery_codes_remaining: enabled ? parseRecoveryHashes(security?.recovery_hashes_json).length : 0,
    updated_at: security?.updated_at ?? null,
  });
});

adminRoutes.post('/2fa/setup', async (c) => {
  const secret = generateBase32Secret(20);
  const now = nowSec();
  await c.env.DB
    .prepare(
      `INSERT INTO admin_security (id, totp_enabled, totp_secret, pending_totp_secret, recovery_hashes_json, updated_at)
       VALUES (1, 0, NULL, ?, '[]', ?)
       ON CONFLICT(id) DO UPDATE SET pending_totp_secret = excluded.pending_totp_secret, updated_at = excluded.updated_at`
    )
    .bind(secret, now)
    .run();

  const issuer = c.env.APP_NAME ?? 'BNPay';
  const otpauthUri = buildOtpAuthUri(secret, issuer, 'Admin');
  return c.json({ secret, otpauth_uri: otpauthUri });
});

adminRoutes.post('/2fa/enable', async (c) => {
  let body: { code?: unknown };
  try {
    body = await c.req.json<{ code?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  const security = await getAdminSecurity(c.env.DB);
  const pendingSecret = security?.pending_totp_secret;
  if (!pendingSecret) {
    return c.json({ error: 'no_pending_2fa_setup' }, 400);
  }

  const ok = await verifyTotpCode(pendingSecret, code);
  if (!ok) {
    return c.json({ error: 'invalid_2fa_code' }, 400);
  }

  const recovery = await generateRecoveryCodes(8);
  const now = nowSec();
  await c.env.DB
    .prepare(
      `UPDATE admin_security
       SET totp_enabled = 1, totp_secret = ?, pending_totp_secret = NULL, recovery_hashes_json = ?, updated_at = ?
       WHERE id = 1`
    )
    .bind(pendingSecret, JSON.stringify(recovery.hashes), now)
    .run();

  await writeAuditLog(c.env.DB, 'admin', '2fa.enable', 'admin_security', '1');
  return c.json({
    ok: true,
    totp_enabled: true,
    recovery_codes: recovery.plain,
  });
});

adminRoutes.post('/2fa/disable', async (c) => {
  const adminPassword = c.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    return c.json({ error: 'server_secrets_not_configured' }, 503);
  }

  let body: { password?: unknown; code?: unknown; recovery_code?: unknown };
  try {
    body = await c.req.json<{ password?: unknown; code?: unknown; recovery_code?: unknown }>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const suppliedHash = await sha256Hex(password);
  const expectedHash = await sha256Hex(adminPassword);
  if (!password || !timingSafeEqual(suppliedHash, expectedHash)) {
    return c.json({ error: 'invalid_credentials' }, 401);
  }

  const security = await getAdminSecurity(c.env.DB);
  if (!security || security.totp_enabled !== 1 || !security.totp_secret) {
    return c.json({ ok: true, totp_enabled: false });
  }

  const otpCode = typeof body.code === 'string' ? body.code.trim() : '';
  const recoveryCode = typeof body.recovery_code === 'string' ? body.recovery_code.trim() : '';
  let verified = false;
  if (otpCode) {
    verified = await verifyTotpCode(security.totp_secret, otpCode);
  } else if (recoveryCode) {
    const consumed = await consumeRecoveryCode(recoveryCode, parseRecoveryHashes(security.recovery_hashes_json));
    verified = consumed.matched;
  }
  if (!verified) {
    return c.json({ error: 'invalid_2fa_code' }, 401);
  }

  await c.env.DB
    .prepare(
      `UPDATE admin_security
       SET totp_enabled = 0, totp_secret = NULL, pending_totp_secret = NULL, recovery_hashes_json = '[]', updated_at = ?
       WHERE id = 1`
    )
    .bind(nowSec())
    .run();

  await writeAuditLog(c.env.DB, 'admin', '2fa.disable', 'admin_security', '1');
  return c.json({ ok: true, totp_enabled: false });
});

adminRoutes.get('/dashboard', async (c) => {
  const now = nowSec();
  // Compute day & month boundaries in Bangladesh Time (Asia/Dhaka, UTC+6)
  const bdNow = new Date((now + BD_OFFSET_SEC) * 1000);
  const startOfDay = Math.floor(
    Date.UTC(bdNow.getUTCFullYear(), bdNow.getUTCMonth(), bdNow.getUTCDate()) / 1000
  ) - BD_OFFSET_SEC;
  const startOfMonth = Math.floor(
    Date.UTC(bdNow.getUTCFullYear(), bdNow.getUTCMonth(), 1) / 1000
  ) - BD_OFFSET_SEC;

  const [todayRes, monthRes, countsRes, devicesRes] = await Promise.all([
    c.env.DB
      .prepare("SELECT COALESCE(SUM(amount_poisha), 0) AS total, COUNT(*) AS count FROM orders WHERE status = 'paid' AND paid_at >= ?")
      .bind(startOfDay)
      .first<{ total: number; count: number }>(),
    c.env.DB
      .prepare("SELECT COALESCE(SUM(amount_poisha), 0) AS total, COUNT(*) AS count FROM orders WHERE status = 'paid' AND paid_at >= ?")
      .bind(startOfMonth)
      .first<{ total: number; count: number }>(),
    c.env.DB
      .prepare(
        `SELECT
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) AS submitted,
          SUM(CASE WHEN status = 'review' THEN 1 ELSE 0 END) AS review,
          SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid
         FROM orders`
      )
      .first<{ pending: number; submitted: number; review: number; paid: number }>(),
    c.env.DB
      .prepare('SELECT id, name, key_prefix, revoked, last_seen_at, last_sms_at FROM devices WHERE revoked = 0 ORDER BY created_at DESC')
      .all<{ id: string; name: string; key_prefix: string; revoked: number; last_seen_at: number | null; last_sms_at: number | null }>(),
  ]);

  const devices = (devicesRes.results ?? []).map((dev) => ({
    ...dev,
    online: dev.last_seen_at !== null && now - dev.last_seen_at <= 300,
  }));

  return c.json({
    today_poisha: todayRes?.total ?? 0,
    today_orders: todayRes?.count ?? 0,
    month_poisha: monthRes?.total ?? 0,
    month_orders: monthRes?.count ?? 0,
    pending_count: (countsRes?.pending ?? 0) + (countsRes?.submitted ?? 0),
    review_count: countsRes?.review ?? 0,
    paid_count: countsRes?.paid ?? 0,
    devices_online: devices.filter((x) => x.online).length,
    devices_total: devices.length,
    devices,
  });
});

adminRoutes.get('/orders', async (c) => {
  const status = (c.req.query('status') ?? '').trim();
  const method = (c.req.query('method') ?? '').trim();
  const q = (c.req.query('q') ?? '').trim();

  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (status && ['pending', 'submitted', 'paid', 'review', 'expired', 'cancelled'].includes(status)) {
    clauses.push('o.status = ?');
    params.push(status);
  }
  if (method === 'bkash' || method === 'nagad') {
    clauses.push('o.method = ?');
    params.push(method);
  }
  if (q) {
    clauses.push('(o.id LIKE ? OR o.trx_id LIKE ? OR o.external_ref LIKE ? OR p.name LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const sql = `
    SELECT o.*, p.name AS project_name, p.brand_name AS project_brand_name
    FROM orders o
    LEFT JOIN projects p ON p.id = o.project_id
    ${where}
    ORDER BY o.created_at DESC
    LIMIT 100
  `;
  const rows = await c.env.DB.prepare(sql).bind(...params).all();
  return c.json({ orders: rows.results ?? [] });
});

adminRoutes.post('/orders/:id/approve', async (c) => {
  const orderId = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as { note?: string };
  const now = nowSec();
  const order = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>();
  if (!order) return c.json({ error: 'order_not_found' }, 404);
  if (order.status === 'paid') return c.json({ ok: true, status: 'paid' });

  await c.env.DB
    .prepare("UPDATE orders SET status = 'paid', paid_at = ?, review_reason = NULL, updated_at = ? WHERE id = ?")
    .bind(now, now, orderId)
    .run();

  const webhookLogId = await enqueueOrderPaidWebhook(c.env.DB, orderId, now);
  if (webhookLogId) {
    c.executionCtx.waitUntil(deliverWebhookById(c.env.DB, webhookLogId));
  }

  await writeAuditLog(c.env.DB, 'admin', 'order.approve', 'order', orderId, {
    prev_status: order.status,
    note: String(body.note ?? '').slice(0, 200),
  });
  return c.json({ ok: true, status: 'paid' });
});

adminRoutes.post('/orders/:id/reject', async (c) => {
  const orderId = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as { note?: string };
  const now = nowSec();
  const order = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>();
  if (!order) return c.json({ error: 'order_not_found' }, 404);

  await c.env.DB
    .prepare("UPDATE orders SET status = 'cancelled', review_reason = ?, updated_at = ? WHERE id = ?")
    .bind(String(body.note ?? 'rejected_by_admin').slice(0, 200), now, orderId)
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'order.reject', 'order', orderId, {
    prev_status: order.status,
    note: String(body.note ?? '').slice(0, 200),
  });
  return c.json({ ok: true, status: 'cancelled' });
});

adminRoutes.get('/payments', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const rows = q
    ? await c.env.DB
        .prepare('SELECT * FROM payments WHERE trx_id LIKE ? OR sender LIKE ? ORDER BY received_at DESC LIMIT 100')
        .bind(`%${q}%`, `%${q}%`)
        .all()
    : await c.env.DB
        .prepare('SELECT * FROM payments ORDER BY received_at DESC LIMIT 100')
        .all();
  return c.json({ payments: rows.results ?? [] });
});

adminRoutes.get('/projects', async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT id, name, brand_name, logo_url, api_key_prefix, webhook_url, allowed_redirect_domains,
              default_redirect_url, bkash_enabled, nagad_enabled, enabled, created_at, updated_at
       FROM projects ORDER BY created_at DESC`
    )
    .all<Omit<ProjectRow, 'api_key_hash' | 'webhook_secret'>>();
  return c.json({ projects: rows.results ?? [] });
});

adminRoutes.post('/projects', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) return c.json({ error: 'project_name_required' }, 400);

  const brandName = typeof body.brand_name === 'string' && body.brand_name.trim() ? body.brand_name.trim().slice(0, 80) : null;
  const logoUrl = typeof body.logo_url === 'string' && body.logo_url.trim() ? body.logo_url.trim() : null;
  if (logoUrl && !isSafeHttpOrHttpsUrl(logoUrl, true)) {
    return c.json({ error: 'logo_url_must_be_https' }, 400);
  }

  const webhookUrl = typeof body.webhook_url === 'string' && body.webhook_url.trim() ? body.webhook_url.trim() : null;
  if (webhookUrl && !isSafeWebhookUrl(webhookUrl)) {
    return c.json({ error: 'invalid_webhook_url' }, 400);
  }

  const allowedDomains =
    typeof body.allowed_redirect_domains === 'string' ? body.allowed_redirect_domains.trim().slice(0, 500) : '';

  const defaultRedirectUrl =
    typeof body.default_redirect_url === 'string' && body.default_redirect_url.trim()
      ? body.default_redirect_url.trim()
      : null;
  if (defaultRedirectUrl) {
    if (!defaultRedirectUrl.startsWith('https://')) {
      return c.json({ error: 'default_redirect_url_must_be_https' }, 400);
    }
    if (allowedDomains && !isAllowedRedirectUrl(defaultRedirectUrl, allowedDomains)) {
      return c.json({ error: 'redirect_domain_not_allowed' }, 400);
    }
  }

  const bkashEnabled = typeof body.bkash_enabled === 'boolean' ? (body.bkash_enabled ? 1 : 0) : 1;
  const nagadEnabled = typeof body.nagad_enabled === 'boolean' ? (body.nagad_enabled ? 1 : 0) : 1;

  const { fullKey, prefix } = generateApiKey();
  const apiKeyHash = await sha256Hex(fullKey);
  const webhookSecret = `whsec_${randomHex(24)}`;
  const id = generateId('prj', 8);
  const now = nowSec();

  await c.env.DB
    .prepare(
      `INSERT INTO projects
        (id, name, brand_name, logo_url, api_key_prefix, api_key_hash, webhook_url, webhook_secret,
         allowed_redirect_domains, default_redirect_url, bkash_enabled, nagad_enabled, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .bind(
      id,
      name,
      brandName,
      logoUrl,
      prefix,
      apiKeyHash,
      webhookUrl,
      webhookSecret,
      allowedDomains,
      defaultRedirectUrl,
      bkashEnabled,
      nagadEnabled,
      now,
      now
    )
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'project.create', 'project', id, {
    name,
    brand_name: brandName,
    bkash_enabled: bkashEnabled,
    nagad_enabled: nagadEnabled,
  });

  // Return plaintext API key and webhook secret ONCE on creation
  return c.json(
    {
      id,
      name,
      brand_name: brandName,
      logo_url: logoUrl,
      api_key: fullKey,
      api_key_prefix: prefix,
      webhook_url: webhookUrl,
      webhook_secret: webhookSecret,
      allowed_redirect_domains: allowedDomains,
      default_redirect_url: defaultRedirectUrl,
      bkash_enabled: bkashEnabled,
      nagad_enabled: nagadEnabled,
      enabled: 1,
    },
    201
  );
});

adminRoutes.post('/projects/:id/rotate-key', async (c) => {
  const id = c.req.param('id');
  const { fullKey, prefix } = generateApiKey();
  const hash = await sha256Hex(fullKey);
  const now = nowSec();
  const res = await c.env.DB
    .prepare('UPDATE projects SET api_key_prefix = ?, api_key_hash = ?, updated_at = ? WHERE id = ?')
    .bind(prefix, hash, now, id)
    .run();
  if ((res.meta.changes ?? 0) === 0) return c.json({ error: 'project_not_found' }, 404);
  await writeAuditLog(c.env.DB, 'admin', 'project.rotate_key', 'project', id);
  return c.json({ id, api_key: fullKey, api_key_prefix: prefix });
});

adminRoutes.patch('/projects/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const existing = await c.env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first<ProjectRow>();
  if (!existing) return c.json({ error: 'project_not_found' }, 404);

  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : existing.name;
  const brandName =
    body.brand_name === null
      ? null
      : typeof body.brand_name === 'string'
        ? body.brand_name.trim().slice(0, 80) || null
        : existing.brand_name;
  const logoUrl =
    body.logo_url === null
      ? null
      : typeof body.logo_url === 'string'
        ? body.logo_url.trim() || null
        : existing.logo_url;
  if (logoUrl && !isSafeHttpOrHttpsUrl(logoUrl, true)) {
    return c.json({ error: 'logo_url_must_be_https' }, 400);
  }
  const webhookUrl =
    body.webhook_url === null
      ? null
      : typeof body.webhook_url === 'string'
        ? body.webhook_url.trim() || null
        : existing.webhook_url;
  if (webhookUrl && !isSafeWebhookUrl(webhookUrl)) {
    return c.json({ error: 'invalid_webhook_url' }, 400);
  }
  const allowedDomains =
    typeof body.allowed_redirect_domains === 'string'
      ? body.allowed_redirect_domains.trim().slice(0, 500)
      : existing.allowed_redirect_domains;
  const defaultRedirectUrl =
    body.default_redirect_url === null
      ? null
      : typeof body.default_redirect_url === 'string'
        ? body.default_redirect_url.trim() || null
        : (existing.default_redirect_url ?? null);
  if (defaultRedirectUrl) {
    if (!defaultRedirectUrl.startsWith('https://')) {
      return c.json({ error: 'default_redirect_url_must_be_https' }, 400);
    }
    if (allowedDomains && !isAllowedRedirectUrl(defaultRedirectUrl, allowedDomains)) {
      return c.json({ error: 'redirect_domain_not_allowed' }, 400);
    }
  }
  const bkashEnabled =
    typeof body.bkash_enabled === 'boolean' ? (body.bkash_enabled ? 1 : 0) : (existing.bkash_enabled ?? 1);
  const nagadEnabled =
    typeof body.nagad_enabled === 'boolean' ? (body.nagad_enabled ? 1 : 0) : (existing.nagad_enabled ?? 1);
  const enabled = typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled;

  // Regenerate API key ONLY when project identity/config fields change (NOT for method/enabled toggles)
  const identityChanged =
    name !== existing.name ||
    (brandName ?? null) !== (existing.brand_name ?? null) ||
    (logoUrl ?? null) !== (existing.logo_url ?? null) ||
    (webhookUrl ?? null) !== (existing.webhook_url ?? null) ||
    allowedDomains !== existing.allowed_redirect_domains ||
    (defaultRedirectUrl ?? null) !== (existing.default_redirect_url ?? null);

  let newApiKey: string | null = null;
  let newPrefix = existing.api_key_prefix;
  let newHash = existing.api_key_hash;
  if (identityChanged) {
    const generated = generateApiKey();
    newApiKey = generated.fullKey;
    newPrefix = generated.prefix;
    newHash = await sha256Hex(generated.fullKey);
  }

  await c.env.DB
    .prepare(
      `UPDATE projects
       SET name = ?, brand_name = ?, logo_url = ?, api_key_prefix = ?, api_key_hash = ?,
           webhook_url = ?, allowed_redirect_domains = ?, default_redirect_url = ?,
           bkash_enabled = ?, nagad_enabled = ?, enabled = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      name,
      brandName,
      logoUrl,
      newPrefix,
      newHash,
      webhookUrl,
      allowedDomains,
      defaultRedirectUrl,
      bkashEnabled,
      nagadEnabled,
      enabled,
      nowSec(),
      id
    )
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'project.update', 'project', id, {
    name,
    brand_name: brandName,
    bkash_enabled: bkashEnabled,
    nagad_enabled: nagadEnabled,
    enabled,
    key_rotated: identityChanged,
  });
  return c.json({
    ok: true,
    id,
    key_rotated: identityChanged,
    api_key: newApiKey,
    api_key_prefix: newPrefix,
  });
});

adminRoutes.delete('/projects/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, name FROM projects WHERE id = ?').bind(id).first<Pick<ProjectRow, 'id' | 'name'>>();
  if (!existing) return c.json({ error: 'project_not_found' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as { confirm_name?: unknown };
  const confirmName = typeof body.confirm_name === 'string' ? body.confirm_name.trim() : '';
  if (confirmName !== existing.name) {
    return c.json({ error: 'confirm_name_mismatch' }, 400);
  }

  // Detach real incoming SMS payment rows first so financial proof is preserved, then remove dependent logs, orders, and project
  await c.env.DB.batch([
    c.env.DB
      .prepare(
        "UPDATE payments SET order_id = NULL, status = 'unmatched' WHERE order_id IN (SELECT id FROM orders WHERE project_id = ?)"
      )
      .bind(id),
    c.env.DB
      .prepare('DELETE FROM webhook_logs WHERE project_id = ? OR order_id IN (SELECT id FROM orders WHERE project_id = ?)')
      .bind(id, id),
    c.env.DB.prepare('DELETE FROM orders WHERE project_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(id),
  ]);

  await writeAuditLog(c.env.DB, 'admin', 'project.delete', 'project', id, { name: existing.name });
  return c.json({ ok: true, id, deleted: true });
});

adminRoutes.get('/devices', async (c) => {
  const now = nowSec();
  const rows = await c.env.DB
    .prepare('SELECT id, name, key_prefix, revoked, last_seen_at, last_sms_at, created_at FROM devices ORDER BY created_at DESC')
    .all<{ id: string; name: string; key_prefix: string; revoked: number; last_seen_at: number | null; last_sms_at: number | null; created_at: number }>();
  const devices = (rows.results ?? []).map((d) => ({
    ...d,
    online: d.revoked === 0 && d.last_seen_at !== null && now - d.last_seen_at <= 300,
  }));
  return c.json({ devices });
});

adminRoutes.post('/devices', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
  if (!name) return c.json({ error: 'device_name_required' }, 400);

  const id = generateId('dev', 8);
  const { secret, prefix } = generateDeviceSecret();
  const now = nowSec();

  await c.env.DB
    .prepare('INSERT INTO devices (id, name, key_prefix, hmac_secret, revoked, created_at) VALUES (?, ?, ?, ?, 0, ?)')
    .bind(id, name, prefix, secret, now)
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'device.create', 'device', id, { name });

  const origin = new URL(c.req.url).origin;
  const qrPayload = JSON.stringify({
    v: 1,
    url: origin,
    device_id: id,
    device_name: name,
    device_key: secret,
  });

  // Secret and QR payload returned ONCE on creation
  return c.json({ id, name, key_prefix: prefix, device_key: secret, qr_payload: qrPayload }, 201);
});

adminRoutes.post('/devices/:id/revoke', async (c) => {
  const id = c.req.param('id');
  const res = await c.env.DB.prepare('UPDATE devices SET revoked = 1 WHERE id = ?').bind(id).run();
  if ((res.meta.changes ?? 0) === 0) return c.json({ error: 'device_not_found' }, 404);
  await writeAuditLog(c.env.DB, 'admin', 'device.revoke', 'device', id);
  return c.json({ ok: true, id });
});

adminRoutes.get('/settings', async (c) => {
  const settings = await getSettings(c.env.DB);
  return c.json({ settings });
});

adminRoutes.put('/settings', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const current = await getSettings(c.env.DB);
  const businessName =
    typeof body.business_name === 'string' && body.business_name.trim()
      ? body.business_name.trim().slice(0, 80)
      : current.business_name;
  const logoUrl =
    body.logo_url === null
      ? null
      : typeof body.logo_url === 'string'
        ? body.logo_url.trim() || null
        : current.logo_url;
  if (logoUrl && !isSafeHttpOrHttpsUrl(logoUrl, true)) {
    return c.json({ error: 'logo_url_must_be_https' }, 400);
  }
  const bkashNumber = typeof body.bkash_number === 'string' ? body.bkash_number.trim().slice(0, 20) : current.bkash_number;
  const bkashType = typeof body.bkash_type === 'string' ? body.bkash_type.trim().slice(0, 20) : current.bkash_type;
  const nagadNumber = typeof body.nagad_number === 'string' ? body.nagad_number.trim().slice(0, 20) : current.nagad_number;
  const nagadType = typeof body.nagad_type === 'string' ? body.nagad_type.trim().slice(0, 20) : current.nagad_type;
  const expiry =
    typeof body.order_expiry_minutes === 'number'
      ? Math.max(5, Math.min(1440, Math.floor(body.order_expiry_minutes)))
      : current.order_expiry_minutes;
  const windowBefore =
    typeof body.sms_window_before_minutes === 'number'
      ? Math.max(1, Math.min(120, Math.floor(body.sms_window_before_minutes)))
      : current.sms_window_before_minutes;

  await c.env.DB
    .prepare(
      `UPDATE settings
       SET business_name = ?, logo_url = ?, bkash_number = ?, bkash_type = ?, nagad_number = ?, nagad_type = ?,
           order_expiry_minutes = ?, sms_window_before_minutes = ?, updated_at = ?
       WHERE id = 1`
    )
    .bind(businessName, logoUrl, bkashNumber, bkashType, nagadNumber, nagadType, expiry, windowBefore, nowSec())
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'settings.update', 'settings', '1', { business_name: businessName });
  return c.json({ ok: true, settings: await getSettings(c.env.DB) });
});

adminRoutes.get('/audit-logs', async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100')
    .all();
  return c.json({ logs: rows.results ?? [] });
});

adminRoutes.get('/webhook-logs', async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT * FROM webhook_logs ORDER BY created_at DESC LIMIT 100')
    .all();
  return c.json({ logs: rows.results ?? [] });
});

adminRoutes.get('/parser-rules', async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT * FROM sms_parser_rules ORDER BY method ASC, id ASC')
    .all<SmsParserRuleRow>();
  return c.json({ rules: rows.results ?? [] });
});

adminRoutes.put('/parser-rules/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB
    .prepare('SELECT * FROM sms_parser_rules WHERE id = ?')
    .bind(id)
    .first<SmsParserRuleRow>();
  if (!existing) return c.json({ error: 'rule_not_found' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const senderPattern =
    typeof body.sender_pattern === 'string' && body.sender_pattern.trim()
      ? body.sender_pattern.trim().slice(0, 200)
      : existing.sender_pattern;
  const bodyRegex =
    typeof body.body_regex === 'string' && body.body_regex.trim()
      ? body.body_regex.trim().slice(0, 800)
      : existing.body_regex;
  const amountGroup =
    typeof body.amount_group === 'number' && Number.isInteger(body.amount_group) && body.amount_group >= 1
      ? Math.min(body.amount_group, 10)
      : existing.amount_group;
  const trxIdGroup =
    typeof body.trx_id_group === 'number' && Number.isInteger(body.trx_id_group) && body.trx_id_group >= 1
      ? Math.min(body.trx_id_group, 10)
      : existing.trx_id_group;
  const rejectKeywords =
    typeof body.reject_keywords === 'string'
      ? body.reject_keywords.trim().slice(0, 500)
      : existing.reject_keywords;
  const enabled = typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled;
  const notes =
    body.notes === null
      ? null
      : typeof body.notes === 'string'
        ? body.notes.trim().slice(0, 300) || null
        : existing.notes;

  // Validate regex syntax before saving
  try {
    new RegExp(senderPattern, 'i');
    new RegExp(bodyRegex, 'is');
  } catch {
    return c.json({ error: 'invalid_regex_pattern' }, 400);
  }

  await c.env.DB
    .prepare(
      `UPDATE sms_parser_rules
       SET sender_pattern = ?, body_regex = ?, amount_group = ?, trx_id_group = ?,
           reject_keywords = ?, enabled = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(senderPattern, bodyRegex, amountGroup, trxIdGroup, rejectKeywords, enabled, notes, nowSec(), id)
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'parser_rule.update', 'sms_parser_rule', id, { enabled });
  return c.json({ ok: true, id });
});

adminRoutes.post('/parser-rules/test', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    sender?: unknown;
    body?: unknown;
    rule?: Record<string, unknown>;
  };
  const sender = typeof body.sender === 'string' ? body.sender.trim() : '';
  const smsBody = typeof body.body === 'string' ? body.body : '';
  if (!sender || !smsBody) {
    return c.json({ error: 'sender_and_body_required' }, 400);
  }

  let rules: SmsParserRuleRow[];
  if (body.rule && typeof body.rule === 'object') {
    const r = body.rule;
    const method = r.method === 'bkash' || r.method === 'nagad' ? r.method : 'bkash';
    rules = [
      {
        id: 'preview',
        method,
        name: 'Preview Rule',
        sender_pattern: typeof r.sender_pattern === 'string' ? r.sender_pattern : `^${method}$`,
        body_regex: typeof r.body_regex === 'string' ? r.body_regex : '',
        amount_group: typeof r.amount_group === 'number' ? r.amount_group : 1,
        trx_id_group: typeof r.trx_id_group === 'number' ? r.trx_id_group : 2,
        reject_keywords: typeof r.reject_keywords === 'string' ? r.reject_keywords : '',
        enabled: 1,
        notes: null,
        updated_at: nowSec(),
      },
    ];
  } else {
    const res = await c.env.DB
      .prepare('SELECT * FROM sms_parser_rules WHERE enabled = 1 ORDER BY method ASC, id ASC')
      .all<SmsParserRuleRow>();
    rules = res.results ?? [];
  }

  const parsed = parseIncomingSms(sender, smsBody, rules);
  return c.json({ result: parsed });
});
