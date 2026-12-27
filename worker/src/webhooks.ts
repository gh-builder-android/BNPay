import { generateId, hmacSha256Hex, nowSec } from './crypto';
import type { OrderRow, ProjectRow, WebhookLogRow } from './types';
import { isSafeWebhookUrl } from './security';

const RETRY_DELAYS_SECONDS = [60, 300, 900, 3600, 10800]; // 1m, 5m, 15m, 1h, 3h

export async function enqueueOrderPaidWebhook(
  db: D1Database,
  orderId: string,
  now: number = nowSec()
): Promise<string | null> {
  const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>();
  if (!order) return null;

  const project = await db.prepare('SELECT * FROM projects WHERE id = ?').bind(order.project_id).first<ProjectRow>();
  if (!project || !project.webhook_url || !isSafeWebhookUrl(project.webhook_url)) {
    return null;
  }

  const payload = JSON.stringify({
    event: 'order.paid',
    order_id: order.id,
    external_ref: order.external_ref,
    project_id: order.project_id,
    amount_poisha: order.amount_poisha,
    amount_bdt: (order.amount_poisha / 100).toFixed(2),
    method: order.method,
    trx_id: order.trx_id,
    status: order.status,
    paid_at: order.paid_at,
    metadata: safeParseJson(order.metadata_json),
  });

  const logId = generateId('whk');
  await db
    .prepare(
      `INSERT INTO webhook_logs
        (id, order_id, project_id, event, url, payload_json, attempts, next_retry_at, delivered, created_at, updated_at)
       VALUES (?, ?, ?, 'order.paid', ?, ?, 0, ?, 0, ?, ?)`
    )
    .bind(logId, order.id, project.id, project.webhook_url, payload, now, now, now)
    .run();

  return logId;
}

export async function deliverWebhookById(db: D1Database, webhookLogId: string): Promise<boolean> {
  const log = await db.prepare('SELECT * FROM webhook_logs WHERE id = ?').bind(webhookLogId).first<WebhookLogRow>();
  if (!log || log.delivered === 1) return false;
  if (!isSafeWebhookUrl(log.url)) {
    await db
      .prepare('UPDATE webhook_logs SET response_body = ?, next_retry_at = NULL, updated_at = ? WHERE id = ?')
      .bind('Blocked unsafe webhook URL', nowSec(), log.id)
      .run();
    return false;
  }

  const project = await db.prepare('SELECT webhook_secret FROM projects WHERE id = ?').bind(log.project_id).first<{ webhook_secret: string | null }>();
  const timestamp = String(nowSec());
  const secret = project?.webhook_secret ?? '';
  const signature = secret ? await hmacSha256Hex(secret, `${timestamp}\n${log.payload_json}`) : '';

  const attempt = log.attempts + 1;
  const now = nowSec();
  let statusCode: number | null = null;
  let responseBody = '';
  let delivered = 0;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(log.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-BNPay-Event': log.event,
        'X-BNPay-Timestamp': timestamp,
        'X-BNPay-Signature': signature ? `sha256=${signature}` : '',
        'User-Agent': 'BNPay-Webhook/1.0',
      },
      body: log.payload_json,
      signal: controller.signal,
    });
    clearTimeout(timer);
    statusCode = res.status;
    responseBody = (await res.text()).slice(0, 500);
    delivered = res.ok ? 1 : 0;
  } catch (err) {
    responseBody = err instanceof Error ? err.message.slice(0, 300) : 'network_error';
  }

  const nextRetryAt =
    delivered === 1 || attempt > RETRY_DELAYS_SECONDS.length
      ? null
      : now + RETRY_DELAYS_SECONDS[attempt - 1];

  await db
    .prepare(
      `UPDATE webhook_logs
       SET status_code = ?, response_body = ?, attempts = ?, delivered = ?, next_retry_at = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(statusCode, responseBody, attempt, delivered, nextRetryAt, now, log.id)
    .run();

  return delivered === 1;
}

export async function processDueWebhooks(db: D1Database, limit = 20): Promise<number> {
  const now = nowSec();
  const rows = await db
    .prepare(
      'SELECT id FROM webhook_logs WHERE delivered = 0 AND next_retry_at IS NOT NULL AND next_retry_at <= ? ORDER BY next_retry_at ASC LIMIT ?'
    )
    .bind(now, limit)
    .all<{ id: string }>();

  let successCount = 0;
  for (const row of rows.results ?? []) {
    if (await deliverWebhookById(db, row.id)) successCount++;
  }
  return successCount;
}

function safeParseJson(raw: string): Record<string, unknown> {
  try {
    const val = JSON.parse(raw);
    return val && typeof val === 'object' ? (val as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
