import { generateId, nowSec } from './crypto';
import type { OrderRow, PaymentMethod, PaymentRow, SettingsRow } from './types';
import { enqueueOrderPaidWebhook } from './webhooks';

export async function getSettings(db: D1Database): Promise<SettingsRow> {
  const row = await db.prepare('SELECT * FROM settings WHERE id = 1').first<SettingsRow>();
  if (row) return row;
  return {
    id: 1,
    business_name: 'BNPay Merchant',
    logo_url: null,
    bkash_number: '',
    bkash_type: 'Personal',
    nagad_number: '',
    nagad_type: 'Personal',
    order_expiry_minutes: 30,
    sms_window_before_minutes: 15,
    updated_at: nowSec(),
  };
}

export interface MatchOutcome {
  outcome: 'paid' | 'review' | 'pending_sms' | 'unmatched' | 'expired' | 'duplicate' | 'stale_sms' | 'conflict';
  orderId?: string;
  paymentId?: string;
  webhookLogId?: string;
}

/**
 * Attempts to atomically pair an existing order with an existing payment.
 * Rules (Blueprint Section 6):
 * 1. TrxID, method, and amount_poisha must ALL match to mark as `paid`.
 * 2. One payment binds to only ONE order (atomic conditional UPDATE + UNIQUE(order_id)).
 * 3. Amount mismatch puts order into `review` for manual admin decision.
 * 4. SMS older than `order.created_at - sms_window_before_minutes` is refused.
 * 5. Expired orders are never automatically marked `paid`.
 */
export async function attemptAtomicMatch(
  db: D1Database,
  order: OrderRow,
  payment: PaymentRow,
  smsWindowBeforeMinutes: number,
  now: number = nowSec()
): Promise<MatchOutcome> {
  if (order.status === 'paid') {
    return { outcome: 'duplicate', orderId: order.id, paymentId: payment.id };
  }
  if (order.status === 'expired' || order.expires_at < now) {
    await db
      .prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('pending', 'submitted')")
      .bind(now, order.id)
      .run();
    return { outcome: 'expired', orderId: order.id, paymentId: payment.id };
  }

  // Must not accept SMS that arrived far before order creation
  const earliestAllowed = order.created_at - smsWindowBeforeMinutes * 60;
  if (payment.sms_timestamp < earliestAllowed) {
    await db
      .prepare(
        "UPDATE orders SET status = 'review', review_reason = 'stale_sms_before_order', updated_at = ? WHERE id = ? AND status IN ('pending', 'submitted')"
      )
      .bind(now, order.id)
      .run();
    return { outcome: 'stale_sms', orderId: order.id, paymentId: payment.id };
  }

  // Method & TrxID must match
  if (order.method !== payment.method || order.trx_id !== payment.trx_id) {
    return { outcome: 'unmatched', orderId: order.id, paymentId: payment.id };
  }

  // Check amount: mismatch => review
  if (order.amount_poisha !== payment.amount_poisha) {
    const reason = `amount_mismatch:expected_${order.amount_poisha}_got_${payment.amount_poisha}`;
    const results = await db.batch([
      db
        .prepare(
          "UPDATE payments SET order_id = ?, status = 'review' WHERE id = ? AND order_id IS NULL"
        )
        .bind(order.id, payment.id),
      db
        .prepare(
          "UPDATE orders SET status = 'review', review_reason = ?, updated_at = ? WHERE id = ? AND status IN ('pending', 'submitted')"
        )
        .bind(reason, now, order.id),
    ]);
    if ((results[0].meta.changes ?? 0) === 0 || (results[1].meta.changes ?? 0) === 0) {
      return { outcome: 'conflict', orderId: order.id, paymentId: payment.id };
    }
    return { outcome: 'review', orderId: order.id, paymentId: payment.id };
  }

  // Exact match: atomically claim payment first (UNIQUE order_id + WHERE order_id IS NULL),
  // and guard order status transition in the same D1 batch transaction.
  const results = await db.batch([
    db
      .prepare(
        "UPDATE payments SET order_id = ?, status = 'matched' WHERE id = ? AND order_id IS NULL AND status = 'unmatched'"
      )
      .bind(order.id, payment.id),
    db
      .prepare(
        "UPDATE orders SET status = 'paid', paid_at = ?, review_reason = NULL, updated_at = ? WHERE id = ? AND status IN ('pending', 'submitted') AND EXISTS (SELECT 1 FROM payments WHERE id = ? AND order_id = ?)"
      )
      .bind(now, now, order.id, payment.id, order.id),
  ]);

  const paymentClaimed = (results[0].meta.changes ?? 0) === 1;
  const orderUpdated = (results[1].meta.changes ?? 0) === 1;

  if (!paymentClaimed || !orderUpdated) {
    // Roll back payment claim if order update did not succeed (e.g. concurrent submission won)
    if (paymentClaimed && !orderUpdated) {
      await db
        .prepare("UPDATE payments SET order_id = NULL, status = 'unmatched' WHERE id = ? AND order_id = ?")
        .bind(payment.id, order.id)
        .run();
    }
    return { outcome: 'conflict', orderId: order.id, paymentId: payment.id };
  }

  const webhookLogId = await enqueueOrderPaidWebhook(db, order.id, now);
  return { outcome: 'paid', orderId: order.id, paymentId: payment.id, webhookLogId: webhookLogId ?? undefined };
}

/**
 * Called when a customer submits a TrxID on `/pay/:id/submit`.
 */
export async function submitOrderTrxId(
  db: D1Database,
  orderId: string,
  method: PaymentMethod,
  trxId: string,
  customerPhone?: string
): Promise<MatchOutcome> {
  const now = nowSec();
  const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>();
  if (!order) return { outcome: 'unmatched' };
  if (order.status === 'paid') return { outcome: 'duplicate', orderId };
  if (order.status === 'expired' || order.expires_at < now) {
    await db
      .prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('pending', 'submitted')")
      .bind(now, order.id)
      .run();
    return { outcome: 'expired', orderId };
  }

  // Prevent using a TrxID already claimed by another order
  const existingOrderWithTrx = await db
    .prepare(
      "SELECT id FROM orders WHERE method = ? AND trx_id = ? AND id != ? AND status IN ('paid', 'review') LIMIT 1"
    )
    .bind(method, trxId, orderId)
    .first<{ id: string }>();

  if (existingOrderWithTrx) {
    return { outcome: 'duplicate', orderId };
  }

  // Atomically mark order as submitted (only if pending or resubmitting same order)
  const updateRes = await db
    .prepare(
      "UPDATE orders SET method = ?, trx_id = ?, customer_phone = COALESCE(?, customer_phone), status = 'submitted', updated_at = ? WHERE id = ? AND status IN ('pending', 'submitted')"
    )
    .bind(method, trxId, customerPhone ?? null, now, orderId)
    .run();

  if ((updateRes.meta.changes ?? 0) === 0) {
    return { outcome: 'conflict', orderId };
  }

  // Check if SMS already arrived earlier
  const payment = await db
    .prepare('SELECT * FROM payments WHERE method = ? AND trx_id = ? AND order_id IS NULL LIMIT 1')
    .bind(method, trxId)
    .first<PaymentRow>();

  if (!payment) {
    // Wait for SMS to arrive later (Blueprint rule 3)
    return { outcome: 'pending_sms', orderId };
  }

  const updatedOrder = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>();
  if (!updatedOrder) return { outcome: 'conflict', orderId };

  const settings = await getSettings(db);
  return attemptAtomicMatch(db, updatedOrder, payment, settings.sms_window_before_minutes, now);
}

/**
 * Called when a valid incoming money-received SMS is ingested from an authenticated device.
 */
export async function recordIncomingPaymentAndMatch(
  db: D1Database,
  params: {
    method: PaymentMethod;
    trxId: string;
    amountPoisha: number;
    sender: string;
    rawSms: string;
    deviceId: string;
    smsTimestamp: number;
    parseNote?: string;
  }
): Promise<MatchOutcome> {
  const now = nowSec();
  const paymentId = generateId('pay');

  // Insert with UNIQUE(method, trx_id) to guarantee idempotency across retries
  const insertRes = await db
    .prepare(
      `INSERT OR IGNORE INTO payments
        (id, method, trx_id, amount_poisha, sender, raw_sms, device_id, sms_timestamp, received_at, status, parse_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unmatched', ?)`
    )
    .bind(
      paymentId,
      params.method,
      params.trxId,
      params.amountPoisha,
      params.sender,
      params.rawSms,
      params.deviceId,
      params.smsTimestamp,
      now,
      params.parseNote ?? null
    )
    .run();

  if ((insertRes.meta.changes ?? 0) === 0) {
    return { outcome: 'duplicate' };
  }

  const payment = await db.prepare('SELECT * FROM payments WHERE id = ?').bind(paymentId).first<PaymentRow>();
  if (!payment) return { outcome: 'conflict' };

  // Find a submitted order waiting for this exact (method, trx_id)
  const waitingOrder = await db
    .prepare(
      "SELECT * FROM orders WHERE method = ? AND trx_id = ? AND status = 'submitted' ORDER BY updated_at ASC LIMIT 1"
    )
    .bind(params.method, params.trxId)
    .first<OrderRow>();

  if (!waitingOrder) {
    return { outcome: 'unmatched', paymentId };
  }

  const settings = await getSettings(db);
  return attemptAtomicMatch(db, waitingOrder, payment, settings.sms_window_before_minutes, now);
}

export async function expireStaleOrders(db: D1Database, now: number = nowSec()): Promise<number> {
  const res = await db
    .prepare(
      "UPDATE orders SET status = 'expired', updated_at = ? WHERE status IN ('pending', 'submitted') AND expires_at < ?"
    )
    .bind(now, now)
    .run();
  return res.meta.changes ?? 0;
}
