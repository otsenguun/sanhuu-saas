import Decimal from 'decimal.js';
import type { CashBankAccount, CashBankKind, CashBook, CashBookLine, CashDocType } from '@sanhuu/shared';
import type { LedgerLine } from './ledger-logic';

/**
 * Мөнгөн хөрөнгийн (касс, харилцах) mock тооцоолол. Цэвэр функц, тестлэгдсэн.
 * Бүх мөнгөн тооцоо decimal.js-ээр.
 */

/** КО: касс орлого, КЗ: касс зарлага, БО: банк орлого, БЗ: банк зарлага */
export function cashDocPrefix(kind: CashBankKind, type: CashDocType): string {
  if (kind === 'cash') return type === 'receipt' ? 'КО' : 'КЗ';
  return type === 'receipt' ? 'БО' : 'БЗ';
}

/** "КО-2026-000001" */
export function formatCashDocNumber(prefix: string, year: number | string, seq: number): string {
  return `${prefix}-${year}-${String(seq).padStart(6, '0')}`;
}

/** ЕД-ийн дансны цэвэр үлдэгдэл (Дт - Кт), `upTo` огноог оруулаад */
export function accountNetBalance(lines: LedgerLine[], accountId: string, upTo?: string): Decimal {
  let net = new Decimal(0);
  for (const l of lines) {
    if (l.accountId !== accountId) continue;
    if (upTo && l.date > upTo) continue;
    net = net.plus(l.debit).minus(l.credit);
  }
  return net;
}

/** Кассын дэвтрийн эх мөр: ЕД-ийн мөр + мөнгөн баримт, харилцагчийн мэдээлэл */
export type CashBookSourceLine = LedgerLine & {
  documentId: string | null;
  documentNumber: string | null;
  partnerName: string | null;
};

/**
 * Кассын / харилцахын дэвтэр. Касс, харилцахын ЕД-ийн дансны мөрүүдээс:
 * эхний үлдэгдэл (from-оос өмнөх Дт-Кт), мөр бүрт орлого = Дт, зарлага = Кт, гүйлгээний дараах үлдэгдэл.
 * Огноо → батлагдсан дараалал → мөрийн дугаараар эрэмбэлнэ.
 */
export function computeCashBook(account: CashBankAccount, lines: CashBookSourceLine[], from: string, to: string): CashBook {
  const relevant = lines.filter((l) => l.accountId === account.accountId && l.date <= to);
  let opening = new Decimal(0);
  for (const l of relevant) if (l.date < from) opening = opening.plus(l.debit).minus(l.credit);

  const inRange = relevant
    .filter((l) => l.date >= from)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.postSeq - b.postSeq || a.lineNo - b.lineNo));

  let running = opening;
  let totalReceipt = new Decimal(0);
  let totalPayment = new Decimal(0);
  const out: CashBookLine[] = inRange.map((l) => {
    running = running.plus(l.debit).minus(l.credit);
    totalReceipt = totalReceipt.plus(l.debit);
    totalPayment = totalPayment.plus(l.credit);
    return {
      date: l.date,
      entryId: l.entryId,
      entryNumber: l.entryNumber,
      documentId: l.documentId,
      documentNumber: l.documentNumber,
      description: l.description,
      partnerName: l.partnerName,
      receipt: new Decimal(l.debit).toFixed(2),
      payment: new Decimal(l.credit).toFixed(2),
      balance: running.toFixed(2),
    };
  });

  return {
    account,
    from,
    to,
    openingBalance: opening.toFixed(2),
    lines: out,
    totalReceipt: totalReceipt.toFixed(2),
    totalPayment: totalPayment.toFixed(2),
    closingBalance: running.toFixed(2),
  };
}
