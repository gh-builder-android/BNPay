# BNPay API Reference

Base URL: `https://<your-worker-domain>`

## 1. Create Order (`POST /api/v1/orders`)
Headers:
- `Authorization: Bearer bnp_live_...`
- `Content-Type: application/json`

Request body:
```json
{
  "amount": "500.00",
  "external_ref": "INV-1001",
  "method": "bkash",
  "redirect_url": "https://shop.example.com/payment-done",
  "metadata": { "user_id": "42" }
}
```
Response (`201 Created`):
```json
{
  "id": "ord_...",
  "project_id": "prj_...",
  "amount_poisha": 50000,
  "amount_bdt": "500.00",
  "status": "pending",
  "pay_url": "https://<your-worker-domain>/pay/ord_...",
  "expires_at": 1730001800
}
```

## 2. Check Order Status (`GET /api/v1/orders/:id`)
Headers:
- `Authorization: Bearer bnp_live_...`

Returns order only if it belongs to the authenticated project.

## 3. Webhook Signature Verification (`order.paid`)
BNPay sends:
- `X-BNPay-Event: order.paid`
- `X-BNPay-Timestamp: <unix_seconds>`
- `X-BNPay-Signature: sha256=<hmac_hex>`

Canonical string:
```
${timestamp}\n${rawRequestBody}
```
Compute `HMAC-SHA256(project.webhook_secret, canonical)` and verify with timing-safe comparison. Reject timestamps older than 300 seconds.

## 4. Device Endpoints (Android App)
- `POST /device/ping`
- `POST /device/sms`

Required headers:
- `X-BNPay-Device-Id: dev_...`
- `X-BNPay-Timestamp: <unix_seconds>`
- `X-BNPay-Signature: sha256=<hmac_hex>`
