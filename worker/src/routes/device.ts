import { Hono } from 'hono';
import { nowSec, verifyDeviceHmac } from '../crypto';
import { recordIncomingPaymentAndMatch } from '../matching';
import { parseIncomingSms } from '../parser';
import { checkRateLimit } from '../security';
import { deliverWebhookById } from '../webhooks';
import type { DeviceRow, Env, SmsParserRuleRow } from '../types';

type DeviceVars = { device: DeviceRow; rawBody: string };

export const deviceRoutes = new Hono<{ Bindings: Env; Variables: DeviceVars }>();

deviceRoutes.use('*', async (c, next) => {
  const deviceId = (c.req.header('X-BNPay-Device-Id') ?? '').trim();
  const timestamp = c.req.header('X-BNPay-Timestamp');
  const signature = c.req.header('X-BNPay-Signature');

  if (!deviceId) {
    return c.json({ error: 'missing_device_id' }, 401);
  }

  const allowed = await checkRateLimit(c.env.DB, `dev:${deviceId}`, 120, 60);
  if (!allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  const device = await c.env.DB
    .prepare('SELECT * FROM devices WHERE id = ? AND revoked = 0 LIMIT 1')
    .bind(deviceId)
    .first<DeviceRow>();

  if (!device) {
    return c.json({ error: 'device_not_authorized' }, 401);
  }

  const rawBody = await c.req.text();
  const verified = await verifyDeviceHmac(device.hmac_secret, timestamp, signature, rawBody);
  if (!verified.ok) {
    return c.json({ error: verified.reason }, 401);
  }

  c.set('device', device);
  c.set('rawBody', rawBody);
  await next();
});

deviceRoutes.post('/ping', async (c) => {
  const device = c.get('device');
  const now = nowSec();
  await c.env.DB
    .prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?')
    .bind(now, device.id)
    .run();

  return c.json({
    ok: true,
    device_id: device.id,
    device_name: device.name,
    server_time: now,
  });
});

deviceRoutes.post('/sms', async (c) => {
  const device = c.get('device');
  const rawBody = c.get('rawBody');

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const sender = typeof payload.sender === 'string' ? payload.sender.trim() : '';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const rawTs = typeof payload.timestamp === 'number' ? payload.timestamp : Number(payload.timestamp);
  const now = nowSec();

  if (!sender || !body || body.length > 2000) {
    return c.json({ error: 'invalid_sms_payload' }, 400);
  }

  // Accept epoch seconds or milliseconds safely
  let smsTimestamp = Number.isFinite(rawTs) && rawTs > 0 ? Math.floor(rawTs) : now;
  if (smsTimestamp > 10_000_000_000) {
    smsTimestamp = Math.floor(smsTimestamp / 1000);
  }

  await c.env.DB
    .prepare('UPDATE devices SET last_seen_at = ?, last_sms_at = ? WHERE id = ?')
    .bind(now, now, device.id)
    .run();

  const rulesRes = await c.env.DB
    .prepare('SELECT * FROM sms_parser_rules WHERE enabled = 1')
    .all<SmsParserRuleRow>();

  const parsed = parseIncomingSms(sender, body, rulesRes.results ?? []);
  if (!parsed.accepted) {
    // Return 200 with ignored status so the Android queue marks non-payment SMS as processed (no pointless retry loops)
    return c.json({
      ok: true,
      accepted: false,
      reason: parsed.reason,
    });
  }

  const outcome = await recordIncomingPaymentAndMatch(c.env.DB, {
    method: parsed.method,
    trxId: parsed.trxId,
    amountPoisha: parsed.amountPoisha,
    sender,
    rawSms: body.slice(0, 1000),
    deviceId: device.id,
    smsTimestamp,
    parseNote: parsed.ruleId,
  });

  if (outcome.outcome === 'paid' && outcome.webhookLogId) {
    c.executionCtx.waitUntil(deliverWebhookById(c.env.DB, outcome.webhookLogId));
  }

  return c.json({
    ok: true,
    accepted: true,
    method: parsed.method,
    trx_id: parsed.trxId,
    amount_poisha: parsed.amountPoisha,
    match_outcome: outcome.outcome,
  });
});
