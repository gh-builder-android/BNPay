import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { expireStaleOrders } from './matching';
import { adminRoutes } from './routes/admin';
import { deviceRoutes } from './routes/device';
import { payRoutes } from './routes/pay';
import { v1Routes } from './routes/v1';
import type { Env } from './types';
import { processDueWebhooks } from './webhooks';

const app = new Hono<{ Bindings: Env }>();

app.use('*', secureHeaders());

app.get('/health', (c) => c.json({ ok: true, app: c.env.APP_NAME ?? 'BNPay' }));

app.route('/api/v1', v1Routes);
app.route('/pay', payRoutes);
app.route('/device', deviceRoutes);
app.route('/admin', adminRoutes);

// Fallback to React SPA static assets for /pay/:id, /admin, /
app.get('*', async (c) => {
  if (c.env.ASSETS) {
    const res = await c.env.ASSETS.fetch(c.req.raw);
    if (res.status !== 404) return res;
    const indexUrl = new URL('/index.html', c.req.url);
    return c.env.ASSETS.fetch(new Request(indexUrl.toString()));
  }
  return c.json({ error: 'not_found' }, 404);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      Promise.all([expireStaleOrders(env.DB), processDueWebhooks(env.DB)]).then(() => undefined)
    );
  },
};
