import { Hono } from 'hono';
import { generateOrderId, nowSec, parseAmountToPoisha, sha256Hex } from '../crypto';
import { getSettings } from '../matching';
import { isAllowedRedirectUrl } from '../security';
import type { Env, OrderRow, ProjectRow } from '../types';

type V1Vars = { project: ProjectRow };

export const v1Routes = new Hono<{ Bindings: Env; Variables: V1Vars }>();

v1Routes.use('*', async (c, next) => {
  const auth = c.req.header('Authorization') ?? '';
  const apiKey = auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : (c.req.header('X-API-Key') ?? '').trim();

  if (!apiKey || !apiKey.startsWith('bnp_')) {
    return c.json({ error: 'missing_or_invalid_api_key' }, 401);
  }

  const keyHash = await sha256Hex(apiKey);
  const project = await c.env.DB
    .prepare('SELECT * FROM projects WHERE api_key_hash = ? AND enabled = 1 LIMIT 1')
    .bind(keyHash)
    .first<ProjectRow>();

  if (!project) {
    return c.json({ error: 'unauthorized_project' }, 401);
  }

  c.set('project', project);
  await next();
});

v1Routes.post('/orders', async (c) => {
  const project = c.get('project');
  let body: Record<string, unknown>;
  try {
    body = await c.req.json<Record<string, unknown>>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  let amountPoisha: number | null = null;
  if (typeof body.amount_poisha === 'number' && Number.isSafeInteger(body.amount_poisha) && body.amount_poisha > 0) {
    amountPoisha = body.amount_poisha;
  } else if (typeof body.amount === 'string' || typeof body.amount === 'number') {
    amountPoisha = parseAmountToPoisha(String(body.amount));
  }

  if (amountPoisha === null || amountPoisha < 100 || amountPoisha > 50_000_000) {
    return c.json({ error: 'invalid_amount', detail: 'Amount must be between 1.00 BDT and 500,000.00 BDT' }, 400);
  }

  const bkashEnabled = (project.bkash_enabled ?? 1) === 1;
  const nagadEnabled = (project.nagad_enabled ?? 1) === 1;
  if (!bkashEnabled && !nagadEnabled) {
    return c.json({ error: 'no_payment_method_enabled' }, 400);
  }

  const method =
    body.method === 'bkash' || body.method === 'nagad' ? body.method : null;
  if (method === 'bkash' && !bkashEnabled) {
    return c.json({ error: 'method_disabled_for_project' }, 400);
  }
  if (method === 'nagad' && !nagadEnabled) {
    return c.json({ error: 'method_disabled_for_project' }, 400);
  }

  const externalRef =
    typeof body.external_ref === 'string' ? body.external_ref.trim().slice(0, 120) : null;
  const customerPhone =
    typeof body.customer_phone === 'string' ? body.customer_phone.trim().slice(0, 32) : null;

  let redirectUrl: string | null = null;
  if (typeof body.redirect_url === 'string' && body.redirect_url.trim()) {
    const candidate = body.redirect_url.trim();
    if (!isAllowedRedirectUrl(candidate, project.allowed_redirect_domains)) {
      return c.json({ error: 'redirect_domain_not_allowed' }, 400);
    }
    redirectUrl = candidate;
  } else if (project.default_redirect_url && project.default_redirect_url.trim()) {
    const fallback = project.default_redirect_url.trim();
    if (isAllowedRedirectUrl(fallback, project.allowed_redirect_domains)) {
      redirectUrl = fallback;
    }
  }

  const metadata =
    body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
      ? JSON.stringify(body.metadata).slice(0, 4096)
      : '{}';

  const settings = await getSettings(c.env.DB);
  const now = nowSec();
  const expiresAt = now + Math.max(5, Math.min(1440, settings.order_expiry_minutes)) * 60;
  const orderId = generateOrderId();

  await c.env.DB
    .prepare(
      `INSERT INTO orders
        (id, project_id, external_ref, amount_poisha, method, status, customer_phone, redirect_url, metadata_json, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      orderId,
      project.id,
      externalRef,
      amountPoisha,
      method,
      customerPhone,
      redirectUrl,
      metadata,
      expiresAt,
      now,
      now
    )
    .run();

  const origin = new URL(c.req.url).origin;
  return c.json(
    {
      id: orderId,
      project_id: project.id,
      external_ref: externalRef,
      amount_poisha: amountPoisha,
      amount_bdt: (amountPoisha / 100).toFixed(2),
      method,
      status: 'pending',
      pay_url: `${origin}/pay/${orderId}`,
      expires_at: expiresAt,
      created_at: now,
    },
    201
  );
});

v1Routes.get('/orders/:id', async (c) => {
  const project = c.get('project');
  const orderId = c.req.param('id');

  const order = await c.env.DB
    .prepare('SELECT * FROM orders WHERE id = ? AND project_id = ? LIMIT 1')
    .bind(orderId, project.id)
    .first<OrderRow>();

  if (!order) {
    return c.json({ error: 'order_not_found' }, 404);
  }

  return c.json({
    id: order.id,
    project_id: order.project_id,
    external_ref: order.external_ref,
    amount_poisha: order.amount_poisha,
    amount_bdt: (order.amount_poisha / 100).toFixed(2),
    method: order.method,
    status: order.status,
    trx_id: order.trx_id,
    redirect_url: order.redirect_url,
    metadata: safeJson(order.metadata_json),
    expires_at: order.expires_at,
    paid_at: order.paid_at,
    created_at: order.created_at,
    updated_at: order.updated_at,
  });
});

function safeJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
