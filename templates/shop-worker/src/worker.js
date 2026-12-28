// BNPay Ready-to-Use Shop / Payment Button Worker Template
// Deploy multiple projects by changing WORKER_NAME + secrets (BNPAY_API_KEY, BNPAY_WEBHOOK_SECRET)

const encoder = new TextEncoder();

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a, b) {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.SITE_URL || '').trim().replace(/\/+$/, '');
  const reqOrigin = new URL(request.url).origin;
  if (origin === reqOrigin || (allowed && origin === allowed)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
  }
  return {};
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    // 1) Create a BNPay order and return the hosted checkout pay_url
    if (url.pathname === '/buy' && request.method === 'POST') {
      if (!env.BNPAY_URL || !env.BNPAY_API_KEY) {
        return json({ error: 'BNPAY_URL or BNPAY_API_KEY not configured' }, 500, cors);
      }
      let body = {};
      try {
        body = await request.json();
      } catch {
        return json({ error: 'invalid_json' }, 400, cors);
      }

      const amount = String(body.amount || '').trim();
      const externalRef = String(body.external_ref || `ORD-${Date.now()}`).slice(0, 120);
      const siteUrl = (env.SITE_URL || url.origin).replace(/\/+$/, '');
      const redirectUrl = body.redirect_url || `${siteUrl}/?order={ORDER_ID}`;

      const apiBase = env.BNPAY_URL.replace(/\/+$/, '');
      const createRes = await fetch(`${apiBase}/api/v1/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.BNPAY_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount,
          external_ref: externalRef,
          method: body.method || undefined,
          customer_phone: body.customer_phone || undefined,
          redirect_url: redirectUrl.startsWith('https://') && !redirectUrl.includes('{ORDER_ID}')
            ? redirectUrl
            : undefined,
        }),
      });

      const data = await createRes.json().catch(() => ({}));
      if (!createRes.ok) {
        return json({ error: data.error || 'order_create_failed', detail: data }, createRes.status, cors);
      }

      if (env.ORDERS && data.id) {
        await env.ORDERS.put(
          `order:${data.id}`,
          JSON.stringify({
            id: data.id,
            external_ref: externalRef,
            amount_bdt: data.amount_bdt,
            status: 'pending',
            created_at: Math.floor(Date.now() / 1000),
          }),
          { expirationTtl: 60 * 60 * 24 * 30 }
        );
      }

      return json(data, 201, cors);
    }

    // 2) Check order status (used by storefront polling)
    if (url.pathname === '/order' && request.method === 'GET') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!id) return json({ error: 'missing_order_id' }, 400, cors);

      if (env.ORDERS) {
        const cached = await env.ORDERS.get(`order:${id}`, 'json');
        if (cached && ['paid', 'expired', 'cancelled'].includes(cached.status)) {
          return json(cached, 200, cors);
        }
      }

      if (!env.BNPAY_URL || !env.BNPAY_API_KEY) {
        return json({ error: 'server_not_configured' }, 500, cors);
      }
      const apiBase = env.BNPAY_URL.replace(/\/+$/, '');
      const statusRes = await fetch(`${apiBase}/api/v1/orders/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${env.BNPAY_API_KEY}` },
      });
      const data = await statusRes.json().catch(() => ({}));
      return json(data, statusRes.status, cors);
    }

    // 3) Receive & verify BNPay signed webhook (HMAC-SHA256)
    if (url.pathname === '/webhook' && request.method === 'POST') {
      const secret = env.BNPAY_WEBHOOK_SECRET || '';
      if (!secret) return json({ error: 'webhook_secret_missing' }, 500);

      const rawBody = await request.text();
      const timestamp = request.headers.get('X-BNPay-Timestamp') || '';
      const signature = (request.headers.get('X-BNPay-Signature') || '').replace(/^sha256=/i, '').toLowerCase();

      if (!timestamp || !signature) {
        return json({ error: 'missing_signature_headers' }, 401);
      }
      const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
      if (!Number.isFinite(age) || age > 300) {
        return json({ error: 'stale_webhook_timestamp' }, 401);
      }

      const expected = await hmacSha256Hex(secret, `${timestamp}\n${rawBody}`);
      if (!timingSafeEqual(expected, signature)) {
        return json({ error: 'invalid_webhook_signature' }, 401);
      }

      let payload = {};
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return json({ error: 'invalid_json' }, 400);
      }

      const orderId = payload.order_id || payload.data?.id;
      const event = payload.event || 'order.paid';

      if (env.ORDERS && orderId) {
        const key = `order:${orderId}`;
        const existing = (await env.ORDERS.get(key, 'json')) || { id: orderId };
        if (existing.status === 'paid') {
          // Idempotent duplicate webhook safely acknowledged
          return json({ ok: true, duplicate: true });
        }
        await env.ORDERS.put(
          key,
          JSON.stringify({
            ...existing,
            status: event === 'order.paid' ? 'paid' : existing.status || event,
            trx_id: payload.trx_id || payload.data?.trx_id || null,
            method: payload.method || payload.data?.method || null,
            paid_at: Math.floor(Date.now() / 1000),
          }),
          { expirationTtl: 60 * 60 * 24 * 30 }
        );
      }

      // TODO: এখানে আপনার কাস্টম ডেলিভারি লজিক লিখুন (যেমন ইমেইল পাঠানো বা ডিজিটাল প্রোডাক্ট আনলক করা)
      return json({ ok: true });
    }

    // Serve static files from /public
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('BNPay Shop Worker Template is running.', { status: 200 });
  },
};
