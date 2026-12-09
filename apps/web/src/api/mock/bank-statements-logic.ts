import Decimal from 'decimal.js';
import type { BankStatementSuggestion, OpenItem } from '@sanhuu/shared';

/**
 * Банкны хуулгын mock логик (цэвэр функцууд): давхардлын hash ба санал (suggestion) алгоритм.
 * Гэрээ: packages/shared/src/contracts/bank-statements.ts
 */

export type SugPartner = { id: string; name: string; registrationNumber: string | null; bankAccounts: string[] };
export type SugAccount = { id: string; code: string; name: string; partnerLedger?: 'receivable' | 'payable' | null };
export type SugTemplate = { id: string; counterAccountId: string };
export type SugRule = {
  id: string;
  keyword: string;
  direction: 'in' | 'out' | 'any';
  templateId: string | null;
  counterAccountId: string | null;
  partnerId: string | null;
  priority: number;
  isActive: boolean;
};
export type SugContext = {
  partners: SugPartner[];
  accounts: SugAccount[];
  templates: SugTemplate[];
  rules: SugRule[];
  /** Нээлттэй (open) тооцооны мөрүүд */
  openItems: OpenItem[];
};
export type SugLine = { amount: string; description: string; counterpartyName: string | null; counterpartyAccount: string | null };

/** Давхардлын түлхүүр: данс × огноо × дүн × гүйлгээний утга × лавлагаа */
export function lineHash(accountId: string, l: { date: string; amount: string; description: string; reference: string | null }): string {
  return [accountId, l.date, new Decimal(l.amount).toFixed(2), l.description.trim().toLowerCase(), (l.reference ?? '').trim().toLowerCase()].join('|');
}

/** ХХК/ХК/LLC/«» хасаж жижиг үсэг болгоно */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[«»"'`.,()]/g, ' ')
    .replace(/(^|\s)(ххк|хк|ооо|llc|co|ltd|inc)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const digits = (s: string) => s.replace(/\D/g, '');

const none = (reason: string): BankStatementSuggestion => ({
  confidence: 'none',
  partner: null,
  templateId: null,
  counterAccount: null,
  openItem: null,
  ruleId: null,
  reason,
});

export function suggestForLine(line: SugLine, ctx: SugContext): BankStatementSuggestion {
  const amount = new Decimal(line.amount);
  const incoming = amount.gt(0);
  const abs = amount.abs();
  const text = `${line.description} ${line.counterpartyName ?? ''}`;
  const acc = (id: string | null) => {
    const a = id ? ctx.accounts.find((x) => x.id === id) : undefined;
    return a ? { id: a.id, code: a.code, name: a.name } : null;
  };

  // 1. Харилцагч
  let partner: SugPartner | null = null;
  let matchedBy: 'bank_account' | 'registration_number' | 'name' = 'name';
  let reason = '';
  const cpAcc = line.counterpartyAccount ? digits(line.counterpartyAccount) : '';
  if (cpAcc) {
    partner = ctx.partners.find((p) => p.bankAccounts.some((b) => digits(b) === cpAcc)) ?? null;
    if (partner) {
      matchedBy = 'bank_account';
      reason = `Дансны дугаар (${line.counterpartyAccount}) харилцагчийн данстай таарлаа`;
    }
  }
  if (!partner) {
    const regs: string[] = text.match(/(?<!\d)\d{7}(?!\d)/g) ?? [];
    partner = ctx.partners.find((p) => p.registrationNumber && regs.includes(p.registrationNumber)) ?? null;
    if (partner) {
      matchedBy = 'registration_number';
      reason = `Регистрийн дугаар (${partner.registrationNumber}) таарлаа`;
    }
  }
  if (!partner && line.counterpartyName) {
    const n = normalizeName(line.counterpartyName);
    if (n.length >= 3) {
      partner = ctx.partners.find((p) => normalizeName(p.name) === n) ?? null;
      if (partner) reason = `Нэр («${line.counterpartyName}») таарлаа`;
    }
  }

  // 3. Дүрэм
  const rule = ctx.rules
    .filter((r) => r.isActive && (r.direction === 'any' || (r.direction === 'in') === incoming))
    .sort((a, b) => a.priority - b.priority)
    .find((r) => text.toLowerCase().includes(r.keyword.toLowerCase()));

  // 2. Нээлттэй мөр
  if (partner) {
    const side = incoming ? 'receivable' : 'payable';
    const dir = incoming ? 'debit' : 'credit';
    const cands = ctx.openItems
      .filter((i) => i.status === 'open' && i.partnerId === partner!.id && i.side === side && i.direction === dir)
      .sort((a, b) => a.date.localeCompare(b.date));
    const exact = cands.find((i) => new Decimal(i.remaining).eq(abs));
    const item = exact ?? cands[0];
    if (item) {
      return {
        confidence: exact ? 'high' : 'medium',
        partner: { id: partner.id, name: partner.name, matchedBy },
        templateId: null,
        counterAccount: acc(item.accountId),
        openItem: { lineId: item.lineId, entryNumber: item.entryNumber, documentNumber: item.document?.number ?? null, date: item.date, remaining: item.remaining },
        ruleId: null,
        reason: `${reason}; ${exact ? 'үлдэгдэл дүнтэй тэнцүү нээлттэй мөр' : 'хамгийн хуучин нээлттэй мөр'}`,
      };
    }
  }
  if (rule) {
    const tpl = rule.templateId ? ctx.templates.find((t) => t.id === rule.templateId) : undefined;
    const counterId = tpl?.counterAccountId ?? rule.counterAccountId;
    const rp = partner ?? ctx.partners.find((p) => p.id === rule.partnerId) ?? null;
    return {
      confidence: 'high',
      partner: rp ? { id: rp.id, name: rp.name, matchedBy } : null,
      templateId: rule.templateId,
      counterAccount: acc(counterId),
      openItem: null,
      ruleId: rule.id,
      reason: `Дүрэм: «${rule.keyword}»`,
    };
  }
  if (partner) {
    const a = ctx.accounts.find((x) => x.partnerLedger === (incoming ? 'receivable' : 'payable'));
    return {
      confidence: 'medium',
      partner: { id: partner.id, name: partner.name, matchedBy },
      templateId: null,
      counterAccount: a ? acc(a.id) : null,
      openItem: null,
      ruleId: null,
      reason: `${reason}; нээлттэй мөр олдсонгүй, ${incoming ? 'авлагын' : 'өглөгийн'} тооцооны данс`,
    };
  }
  return none('Санал олдсонгүй');
}
