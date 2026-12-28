import { Hono, type Context } from 'hono';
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

// Serve React SPA static assets (copy response so headers stay editable)
async function serveWeb(c: Context<{ Bindings: Env }>) {
  if (!c.env.ASSETS) return c.json({ error: 'not_found' }, 404);
  let res = await c.env.ASSETS.fetch(c.req.raw);
  if (res.status === 404) {
    res = await c.env.ASSETS.fetch(new Request(new URL('/', c.req.url).toString()));
  }
  return new Response(res.body, res);
}

app.get('/health', (c) => c.json({ ok: true, app: c.env.APP_NAME ?? 'BNPay' }));
app.get('/admin', serveWeb); // must stay above the admin API routes
app.get('/admin/', serveWeb);

app.route('/api/v1', v1Routes);
app.route('/pay', payRoutes);
app.route('/device', deviceRoutes);
app.route('/admin', adminRoutes);

// Fallback for /pay/:id and /
app.get('*', serveWeb);

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      Promise.all([expireStaleOrders(env.DB), processDueWebhooks(env.DB)]).then(() => undefined)
    );
  },
};