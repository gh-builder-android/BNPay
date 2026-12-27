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
import { checkRateLimit, isSafeHttpOrHttpsUrl, isSafeWebhookUrl, writeAuditLog } from '../security';
import { deliverWebhookById, enqueueOrderPaidWebhook } from '../webhooks';
import type { Env, OrderRow, ProjectRow } from '../types';

export const adminRoutes = new Hono<{ Bindings: Env }>();

const SESSION_COOKIE = 'bnpay_admin_session';

function extractToken(c: { req: { header: (n: string) => string | undefined }; }, cookieVal: string | undefined): string | undefined {
  const auth = c.req.header('Authorization') ?? '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return cookieVal;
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

  const token = await signSessionToken(sessionSecret);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  await writeAuditLog(c.env.DB, 'admin', 'login', 'session', 'admin', { ip });
  return c.json({ ok: true, token });
});

adminRoutes.post('/logout', async (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

// Require authenticated admin session for all remaining /admin/* routes
adminRoutes.use('*', async (c, next) => {
  if (c.req.path.endsWith('/login') || c.req.path.endsWith('/logout')) {
    return next();
  }
  const sessionSecret = c.env.SESSION_SECRET;
  if (!sessionSecret) {
    return c.json({ error: 'server_secrets_not_configured' }, 503);
  }

  const cookieToken = getCookie(c, SESSION_COOKIE);
  const authHeader = c.req.header('Authorization');
  const token = extractToken(c, cookieToken);
  const payload = await verifySessionToken(sessionSecret, token);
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

adminRoutes.get('/dashboard', async (c) => {
  const now = nowSec();
  const startOfDay = Math.floor(new Date().setUTCHours(0, 0, 0, 0) / 1000);
  const d = new Date();
  const startOfMonth = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);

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
      'SELECT id, name, brand_name, logo_url, api_key_prefix, webhook_url, allowed_redirect_domains, enabled, created_at, updated_at FROM projects ORDER BY created_at DESC'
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

  const { fullKey, prefix } = generateApiKey();
  const apiKeyHash = await sha256Hex(fullKey);
  const webhookSecret = `whsec_${randomHex(24)}`;
  const id = generateId('prj', 8);
  const now = nowSec();

  await c.env.DB
    .prepare(
      `INSERT INTO projects
        (id, name, brand_name, logo_url, api_key_prefix, api_key_hash, webhook_url, webhook_secret, allowed_redirect_domains, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .bind(id, name, brandName, logoUrl, prefix, apiKeyHash, webhookUrl, webhookSecret, allowedDomains, now, now)
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'project.create', 'project', id, { name, brand_name: brandName });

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
  const enabled = typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled;

  await c.env.DB
    .prepare(
      'UPDATE projects SET name = ?, brand_name = ?, logo_url = ?, webhook_url = ?, allowed_redirect_domains = ?, enabled = ?, updated_at = ? WHERE id = ?'
    )
    .bind(name, brandName, logoUrl, webhookUrl, allowedDomains, enabled, nowSec(), id)
    .run();

  await writeAuditLog(c.env.DB, 'admin', 'project.update', 'project', id, { name, brand_name: brandName, enabled });
  return c.json({ ok: true, id });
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
    .all();
  return c.json({ rules: rows.results ?? [] });
});
