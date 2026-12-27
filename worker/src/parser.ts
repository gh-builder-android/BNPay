import { parseAmountToPoisha, normalizeTrxId } from './crypto';
import type { PaymentMethod, SmsParserRuleRow } from './types';

export interface ParsedSmsResult {
  accepted: true;
  method: PaymentMethod;
  trxId: string;
  amountPoisha: number;
  ruleId: string;
}

export interface RejectedSmsResult {
  accepted: false;
  reason:
    | 'invalid_sender'
    | 'rejected_keyword'
    | 'no_matching_rule'
    | 'invalid_amount'
    | 'invalid_trx_id';
}

export type SmsParseOutcome = ParsedSmsResult | RejectedSmsResult;

export const ALLOWED_SENDERS: Record<string, PaymentMethod> = {
  bkash: 'bkash',
  nagad: 'nagad',
};

export function classifySender(sender: string): PaymentMethod | null {
  const normalized = sender.trim().toLowerCase();
  return ALLOWED_SENDERS[normalized] ?? null;
}

/**
 * Parses incoming SMS strictly using server-stored rules.
 * IMPORTANT: Only exact senders "bKash" and "NAGAD" (case-insensitive) are accepted.
 * Non-payment messages (Cash Out, Send Money sent, OTP, balance alerts, promo) are ignored.
 *
 * Owner should review/update default regex rules in `sms_parser_rules` using real masked samples.
 */
export function parseIncomingSms(
  sender: string,
  body: string,
  rules: SmsParserRuleRow[]
): SmsParseOutcome {
  const method = classifySender(sender);
  if (!method) {
    return { accepted: false, reason: 'invalid_sender' };
  }

  const normalizedBody = body.replace(/\s+/g, ' ').trim();
  const lowerBody = normalizedBody.toLowerCase();

  const candidateRules = rules.filter((r) => r.enabled === 1 && r.method === method);
  let sawRejectKeyword = false;

  for (const rule of candidateRules) {
    try {
      const senderRe = new RegExp(rule.sender_pattern, 'i');
      if (!senderRe.test(sender.trim())) continue;

      const rejectList = rule.reject_keywords
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
      if (rejectList.some((kw) => lowerBody.includes(kw))) {
        sawRejectKeyword = true;
        continue;
      }

      const bodyRe = new RegExp(rule.body_regex, 'i');
      const match = bodyRe.exec(normalizedBody);
      if (!match) continue;

      const amountRaw = match[rule.amount_group];
      const trxRaw = match[rule.trx_id_group];
      if (!amountRaw || !trxRaw) continue;

      const amountPoisha = parseAmountToPoisha(amountRaw);
      if (amountPoisha === null) {
        return { accepted: false, reason: 'invalid_amount' };
      }

      const trxId = normalizeTrxId(trxRaw);
      if (trxId.length < 6 || trxId.length > 20) {
        return { accepted: false, reason: 'invalid_trx_id' };
      }

      return {
        accepted: true,
        method,
        trxId,
        amountPoisha,
        ruleId: rule.id,
      };
    } catch {
      // Skip malformed admin-edited regex safely without crashing ingestion.
      continue;
    }
  }

  return {
    accepted: false,
    reason: sawRejectKeyword ? 'rejected_keyword' : 'no_matching_rule',
  };
}
