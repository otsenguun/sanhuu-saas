import Decimal from 'decimal.js';
import type { CurrencyCode, JournalLineInput } from '@sanhuu/shared';
import { parseMoneyInput } from './money-input';

/** Бичилтийн формын засварлаж буй мөр (дүн нь хэрэглэгчийн оруулсан string) */
export type DraftLine = {
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  description: string;
  /** Iteration 2: авлага/өглөгийн мөрийн харилцагч (сонголттой) */
  partnerId: string;
  /** Сонгогчид харуулах нэр */
  partnerName: string;
  /** Iteration 11: валютын дансны мөрийн валютын дүн */
  amountCurrency: string;
};

/** Дансны валют (null = төгрөг) */
export type CurrencyOf = (accountId: string) => CurrencyCode | null | undefined;

let keySeq = 0;
export const newLineKey = (): string => `l${Date.now().toString(36)}${(keySeq++).toString(36)}`;

export const emptyLine = (patch: Partial<DraftLine> = {}): DraftLine => ({
  key: newLineKey(),
  accountId: '',
  debit: '',
  credit: '',
  description: '',
  partnerId: '',
  partnerName: '',
  amountCurrency: '',
  ...patch,
});

/** Данс, дүн, тайлбар бүгд хоосон мөр — хадгалахад тооцохгүй */
export function isBlankLine(l: DraftLine): boolean {
  return (
    !l.accountId &&
    parseMoneyInput(l.debit).isZero() &&
    parseMoneyInput(l.credit).isZero() &&
    l.description.trim() === '' &&
    !l.partnerId
  );
}

export type LineTotals = {
  totalDebit: string;
  totalCredit: string;
  /** Дебит - Кредит (тэмдэгтэй) */
  difference: string;
  /** Дт = Кт бөгөөд 0-ээс их */
  isBalanced: boolean;
};

export function computeLineTotals(lines: DraftLine[]): LineTotals {
  let d = new Decimal(0);
  let c = new Decimal(0);
  for (const l of lines) {
    d = d.plus(parseMoneyInput(l.debit));
    c = c.plus(parseMoneyInput(l.credit));
  }
  const diff = d.minus(c);
  return {
    totalDebit: d.toFixed(2),
    totalCredit: c.toFixed(2),
    difference: diff.toFixed(2),
    isBalanced: diff.isZero() && d.gt(0),
  };
}

export type LinesValidation = {
  lineErrors: Record<string, string>;
  formError: string | null;
  canSubmit: boolean;
  totals: LineTotals;
};

/**
 * Мөрүүдийг гэрээний дүрмээр шалгана:
 * мөр бүр данстай, зөвхөн дебит эсвэл кредит дүнтэй; хамгийн багадаа 2 мөр; Дт = Кт > 0.
 * `isPostable(accountId)` — данс бүлэг биш, идэвхтэй эсэх.
 */
export function validateLines(
  lines: DraftLine[],
  isPostable: (accountId: string) => boolean = () => true,
  currencyOf: CurrencyOf = () => null,
): LinesValidation {
  const lineErrors: Record<string, string> = {};
  const used = lines.filter((l) => !isBlankLine(l));
  for (const l of used) {
    const d = parseMoneyInput(l.debit);
    const c = parseMoneyInput(l.credit);
    if (!l.accountId) lineErrors[l.key] = 'Данс сонгоно уу';
    else if (!isPostable(l.accountId)) lineErrors[l.key] = 'Энэ данс руу гүйлгээ бичих боломжгүй (бүлэг эсвэл идэвхгүй)';
    else if (d.isZero() === c.isZero()) lineErrors[l.key] = 'Дебит эсвэл кредитийн аль нэгэнд л дүн оруулна';
    else if (currencyOf(l.accountId) && !parseMoneyInput(l.amountCurrency).gt(0)) {
      lineErrors[l.key] = `${currencyOf(l.accountId)} валютын дүнг оруулна уу`;
    }
  }
  const totals = computeLineTotals(used);
  let formError: string | null = null;
  if (used.length < 2) formError = 'Хамгийн багадаа 2 мөр оруулна уу';
  else if (Object.keys(lineErrors).length > 0) formError = 'Мөрүүдийн алдааг засна уу';
  else if (!totals.isBalanced) formError = 'Дебит, кредитийн нийлбэр тэнцүү биш байна';
  return { lineErrors, formError, canSubmit: formError === null, totals };
}

/** API руу илгээх мөрүүд (хоосон мөрийг хасна, дүнг "0.00" хэлбэрт оруулна) */
export function toJournalLineInputs(lines: DraftLine[], currencyOf: CurrencyOf = () => null): JournalLineInput[] {
  return lines
    .filter((l) => !isBlankLine(l))
    .map((l) => {
      const description = l.description.trim();
      const currency = currencyOf(l.accountId);
      return {
        accountId: l.accountId,
        debit: parseMoneyInput(l.debit).toFixed(2),
        credit: parseMoneyInput(l.credit).toFixed(2),
        ...(description ? { description } : {}),
        ...(l.partnerId ? { partnerId: l.partnerId } : {}),
        ...(currency ? { currency, amountCurrency: parseMoneyInput(l.amountCurrency).toFixed(2) } : {}),
      };
    });
}

/** Тэнцүүлэхэд шаардлагатай дүн: Дт илүү бол кредитэд, Кт илүү бол дебитэд */
export function balancingAmount(lines: DraftLine[]): { side: 'debit' | 'credit'; amount: string } | null {
  const diff = new Decimal(computeLineTotals(lines).difference);
  if (diff.isZero()) return null;
  return diff.gt(0) ? { side: 'credit', amount: diff.toFixed(2) } : { side: 'debit', amount: diff.abs().toFixed(2) };
}
