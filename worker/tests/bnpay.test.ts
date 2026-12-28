import { describe, expect, it } from 'vitest';
import {
  hmacSha256Hex,
  nowSec,
  parseAmountToPoisha,
  verifyDeviceHmac,
} from '../src/crypto';
import { parseIncomingSms } from '../src/parser';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  generateBase32Secret,
  generateRecoveryCodes,
  generateTotpCode,
  verifyTotpCode,
} from '../src/totp';
import type { SmsParserRuleRow } from '../src/types';

const draftRules: SmsParserRuleRow[] = [
  {
    id: 'rule_bkash',
    method: 'bkash',
    name: 'bKash Draft',
    sender_pattern: '^bkash$',
    body_regex: '(?:received|cash\\s*in).*?Tk\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?).*?TrxID\\s*[:\\-]?\\s*([A-Z0-9]{6,16})',
    amount_group: 1,
    trx_id_group: 2,
    reject_keywords: 'cash out,you have sent,otp,pin,verification',
    enabled: 1,
    notes: null,
    updated_at: 0,
  },
  {
    id: 'rule_nagad',
    method: 'nagad',
    name: 'Nagad Draft',
    sender_pattern: '^nagad$',
    body_regex: '(?:received|cash\\s*in).*?Tk\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?).*?TxnID\\s*[:\\-]?\\s*([A-Z0-9]{6,16})',
    amount_group: 1,
    trx_id_group: 2,
    reject_keywords: 'cash out,sent,otp,pin,verification',
    enabled: 1,
    notes: null,
    updated_at: 0,
  },
];

describe('BNPay crypto & HMAC verification', () => {
  it('converts BDT amounts to exact integer poisha', () => {
    expect(parseAmountToPoisha('100')).toBe(10000);
    expect(parseAmountToPoisha('1,250.50')).toBe(125050);
    expect(parseAmountToPoisha('0.99')).toBe(99);
    expect(parseAmountToPoisha('0')).toBeNull();
    expect(parseAmountToPoisha('-10')).toBeNull();
    expect(parseAmountToPoisha('12.345')).toBeNull();
  });

  it('accepts valid HMAC and fresh timestamp', async () => {
    const secret = 'bnd_test_secret_123';
    const ts = String(nowSec());
    const body = '{"sender":"bKash","body":"test"}';
    const sig = await hmacSha256Hex(secret, `${ts}\n${body}`);
    const result = await verifyDeviceHmac(secret, ts, `sha256=${sig}`, body);
    expect(result.ok).toBe(true);
  });

  it('rejects wrong HMAC signature', async () => {
    const ts = String(nowSec());
    const result = await verifyDeviceHmac('secret', ts, 'sha256=deadbeef', '{}');
    expect(result.ok).toBe(false);
  });

  it('rejects stale timestamp older than 5 minutes', async () => {
    const secret = 'bnd_test_secret_123';
    const now = 1700000000;
    const oldTs = String(now - 600);
    const body = '{}';
    const sig = await hmacSha256Hex(secret, `${oldTs}\n${body}`);
    const result = await verifyDeviceHmac(secret, oldTs, sig, body, now);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('stale_timestamp');
  });
});

describe('BNPay SMS parser safety', () => {
  it('rejects spoofed senders', () => {
    expect(parseIncomingSms('bKash-Promo', 'Received Tk 500.00 TrxID ABC12345', draftRules)).toEqual({
      accepted: false,
      reason: 'invalid_sender',
    });
    expect(parseIncomingSms('01700000000', 'Cash In Tk 500.00 TrxID ABC12345', draftRules)).toEqual({
      accepted: false,
      reason: 'invalid_sender',
    });
  });

  it('rejects outgoing/cash-out/OTP SMS', () => {
    expect(parseIncomingSms('bKash', 'Cash Out Tk 500.00 TrxID ABC12345', draftRules).accepted).toBe(false);
    expect(parseIncomingSms('NAGAD', 'Your OTP code is 123456', draftRules).accepted).toBe(false);
  });

  it('parses valid incoming bKash and NAGAD draft formats', () => {
    const bkash = parseIncomingSms('bKash', 'You have received Tk 500.00 from 017XXXXXXX. TrxID AB12CD34', draftRules);
    expect(bkash.accepted).toBe(true);
    if (bkash.accepted) {
      expect(bkash.method).toBe('bkash');
      expect(bkash.amountPoisha).toBe(50000);
      expect(bkash.trxId).toBe('AB12CD34');
    }

    const nagad = parseIncomingSms('NAGAD', 'Cash In Tk 1,200.50 TxnID NG987654', draftRules);
    expect(nagad.accepted).toBe(true);
    if (nagad.accepted) {
      expect(nagad.method).toBe('nagad');
      expect(nagad.amountPoisha).toBe(120050);
      expect(nagad.trxId).toBe('NG987654');
    }
  });
});

describe('BNPay Admin TOTP 2FA', () => {
  it('generates and verifies 6-digit TOTP codes with +/-1 step drift', async () => {
    const secret = generateBase32Secret(20);
    const epoch = 1735000000;
    const code = await generateTotpCode(secret, epoch);
    expect(code).toMatch(/^\d{6}$/);
    expect(await verifyTotpCode(secret, code!, epoch)).toBe(true);
    expect(await verifyTotpCode(secret, code!, epoch + 29)).toBe(true);
    expect(await verifyTotpCode(secret, code!, epoch + 90)).toBe(false);
    expect(buildOtpAuthUri(secret, 'BNPay', 'Admin')).toContain('otpauth://totp/');
  });

  it('consumes single-use hashed recovery codes once', async () => {
    const { plain, hashes } = await generateRecoveryCodes(4);
    expect(plain).toHaveLength(4);
    const first = await consumeRecoveryCode(plain[1].toLowerCase(), hashes);
    expect(first.matched).toBe(true);
    expect(first.remaining).toHaveLength(3);
    const replay = await consumeRecoveryCode(plain[1], first.remaining);
    expect(replay.matched).toBe(false);
    expect(replay.remaining).toHaveLength(3);
  });
});
