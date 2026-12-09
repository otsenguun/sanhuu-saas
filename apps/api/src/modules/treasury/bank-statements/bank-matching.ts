import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';

/** Мөрийн hash: sha256(данс|огноо|дүн(2 орон)|утга|лавлагаа) */
export function lineHash(p: {
  accountId: string;
  date: string;
  amount: string;
  description: string;
  reference: string | null;
}): string {
  const raw = `${p.accountId}|${p.date}|${new Decimal(p.amount).toFixed(2)}|${p.description.trim()}|${p.reference ?? ''}`;
  return createHash('sha256').update(raw).digest('hex');
}

/** Нэр normalize: ХХК/ХК/LLC/«» хасаж, жижиг үсэг, зөвхөн үсэг/тоо */
export function normalizeName(v: string): string {
  return v
    .toLowerCase()
    .replace(/[«»"'`.,]/g, ' ')
    .replace(/(^|\s)(ххк|хк|ооо|llc|ltd|co|inc)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Текстээс 7 оронтой тоонуудыг (регистрийн дугаар) түүнэ */
export function extractRegNos(text: string): string[] {
  return text.match(/(?<!\d)\d{7}(?!\d)/g) ?? [];
}

export interface PartnerCandidate {
  id: string;
  name: string;
  registrationNumber: string | null;
  bankAccounts: string[];
}
export interface RuleCandidate {
  id: string;
  keyword: string;
  direction: 'in' | 'out' | 'any';
  templateId: string | null;
  counterAccountId: string | null;
  partnerId: string | null;
}

export interface PartnerMatch {
  partner: PartnerCandidate;
  matchedBy: 'bank_account' | 'registration_number' | 'name';
  confidence: 'high' | 'medium';
  reason: string;
}

export function matchPartner(
  line: { description: string; counterpartyName: string | null; counterpartyAccount: string | null },
  partners: PartnerCandidate[],
): PartnerMatch | null {
  const acc = line.counterpartyAccount?.trim();
  if (acc) {
    const p = partners.find((x) => x.bankAccounts.includes(acc));
    if (p) return { partner: p, matchedBy: 'bank_account', confidence: 'high', reason: `Дансны дугаар ${acc} → ${p.name}` };
  }
  const text = `${line.description} ${line.counterpartyName ?? ''}`;
  for (const reg of extractRegNos(text)) {
    const p = partners.find((x) => x.registrationNumber === reg);
    if (p) return { partner: p, matchedBy: 'registration_number', confidence: 'high', reason: `Регистр ${reg} → ${p.name}` };
  }
  const hay = normalizeName(text);
  const cp = line.counterpartyName ? normalizeName(line.counterpartyName) : '';
  let best: PartnerCandidate | null = null;
  let bestLen = 0;
  for (const p of partners) {
    const n = normalizeName(p.name);
    if (n.length < 3) continue;
    const hit = (cp && cp === n) || hay.includes(n);
    if (hit && n.length > bestLen) {
      best = p;
      bestLen = n.length;
    }
  }
  return best ? { partner: best, matchedBy: 'name', confidence: 'medium', reason: `Нэр таарсан: ${best.name}` } : null;
}

/** priority-аар эрэмбэлсэн дүрмүүдээс эхний таарсныг буцаана */
export function matchRule(
  line: { amount: string; description: string; counterpartyName: string | null },
  rules: RuleCandidate[],
): RuleCandidate | null {
  const inbound = new Decimal(line.amount).gt(0);
  const hay = `${line.description} ${line.counterpartyName ?? ''}`.toLowerCase();
  return (
    rules.find((r) => {
      if (r.direction === 'in' && !inbound) return false;
      if (r.direction === 'out' && inbound) return false;
      return hay.includes(r.keyword.toLowerCase());
    }) ?? null
  );
}
