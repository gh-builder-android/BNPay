import { Hono } from 'hono';
import { normalizeTrxId, nowSec } from '../crypto';
import { getSettings, submitOrderTrxId } from '../matching';
import { checkRateLimit, isSafeHttpOrHttpsUrl } from '../security';
import { deliverWebhookById } from '../webhooks';
import type { Env, OrderRow, ProjectRow } from '../types';

export const payRoutes = new Hono<{ Bindings: Env }>();

payRoutes.get('/:id/status', async (c) => {
  const orderId = c.req.param('id').trim();
  if (!/^ord_[a-f0-9]{20,40}$/.test(orderId)) {
    return c.json({ error: 'invalid_order_id' }, 404);
  }

  const order = await c.env.DB
    .prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
    .bind(orderId)
    .first<OrderRow>();
  if (!order) return c.json({ error: 'order_not_found' }, 404);

  const now = nowSec();
  let status = order.status;
  if ((status === 'pending' || status === 'submitted') && order.expires_at < now) {
    await c.env.DB
      .prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('pending', 'submitted')")
      .bind(now, order.id)
      .run();
    status = 'expired';
  }

  const [project, settings] = await Promise.all([
    c.env.DB
      .prepare('SELECT name, brand_name, logo_url FROM projects WHERE id = ? LIMIT 1')
      .bind(order.project_id)
      .first<Pick<ProjectRow, 'name' | 'brand_name' | 'logo_url'>>(),
    getSettings(c.env.DB),
  ]);

  // Per-project brand_name / logo_url with fallback to global settings
  const effectiveBrandName = project?.brand_name?.trim() || settings.business_name;
  const candidateLogo = project?.logo_url?.trim() || settings.logo_url?.trim() || null;
  const effectiveLogoUrl = isSafeHttpOrHttpsUrl(candidateLogo, true) ? candidateLogo : null;

  return c.json({
    id: order.id,
    brand_name: effectiveBrandName,
    logo_url: effectiveLogoUrl,
    amount_poisha: order.amount_poisha,
    amount_bdt: (order.amount_poisha / 100).toFixed(2),
    method: order.method,
    status,
    trx_id: order.trx_id,
    redirect_url: status === 'paid' ? order.redirect_url : null,
    expires_at: order.expires_at,
    paid_at: order.paid_at,
    methods: {
      bkash: settings.bkash_number
        ? { number: settings.bkash_number, type: settings.bkash_type }
        : null,
      nagad: settings.nagad_number
        ? { number: settings.nagad_number, type: settings.nagad_type }
        : null,
    },
  });
});

payRoutes.post('/:id/submit', async (c) => {
  const orderId = c.req.param('id').trim();
  if (!/^ord_[a-f0-9]{20,40}$/.test(orderId)) {
    return c.json({ error: 'invalid_order_id' }, 404);
  }

  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
  const allowed = await checkRateLimit(c.env.DB, `pay_submit:${ip}:${orderId}`, 10, 60);
  if (!allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = await c.req.json<Record<string, unknown>>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const method = body.method === 'bkash' || body.method === 'nagad' ? body.method : null;
  const trxId = typeof body.trx_id === 'string' ? normalizeTrxId(body.trx_id) : '';
  const customerPhone =
    typeof body.customer_phone === 'string' ? body.customer_phone.trim().slice(0, 32) : undefined;

  if (!method) {
    return c.json({ error: 'invalid_method' }, 400);
  }
  if (trxId.length < 6 || trxId.length > 20) {
    return c.json({ error: 'invalid_trx_id' }, 400);
  }

  const result = await submitOrderTrxId(c.env.DB, orderId, method, trxId, customerPhone);

  if (result.outcome === 'paid' && result.webhookLogId) {
    c.executionCtx.waitUntil(deliverWebhookById(c.env.DB, result.webhookLogId));
  }

  if (result.outcome === 'unmatched') {
    return c.json({ error: 'order_not_found' }, 404);
  }
  if (result.outcome === 'expired') {
    return c.json({ status: 'expired', error: 'order_expired' }, 410);
  }
  if (result.outcome === 'duplicate') {
    return c.json({ error: 'trx_id_already_used' }, 409);
  }
  if (result.outcome === 'conflict') {
    return c.json({ error: 'order_state_conflict' }, 409);
  }

  return c.json({
    order_id: orderId,
    status: result.outcome === 'pending_sms' ? 'submitted' : result.outcome,
    matched: result.outcome === 'paid',
  });
});
