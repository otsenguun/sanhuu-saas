import { formatMoney, type OpeningBalanceLineInput } from '@sanhuu/shared';
import type Decimal from 'decimal.js';
import { dec, fmt, ZERO } from '../../ledger/domain/money';

export interface NormalizedOpeningLine {
  accountId: string;
  partnerId: string | null;
  debit: string;
  credit: string;
}

export interface NormalizedOpening {
  lines: NormalizedOpeningLine[];
  totalDebit: Decimal;
  totalCredit: Decimal;
  /** Дт − Кт */
  difference: Decimal;
}

/**
 * Эхний үлдэгдлийн мөрүүдийг цэгцэлнэ: Дт = Кт = 0 мөрийг хаяна (хүснэгт хэлбэрийн форм бүх дансыг илгээж болно),
 * дүнг 2 оронтой string болгоно, нийлбэр/зөрүүг тооцно. Мөр бүрийн бүтцийг (сөрөг биш, нэг талдаа) contract шалгасан.
 */
export function normalizeOpeningLines(lines: OpeningBalanceLineInput[]): NormalizedOpening {
  let totalDebit = ZERO;
  let totalCredit = ZERO;
  const out: NormalizedOpeningLine[] = [];
  for (const l of lines) {
    const d = dec(l.debit);
    const c = dec(l.credit);
    if (d.isZero() && c.isZero()) continue;
    totalDebit = totalDebit.plus(d);
    totalCredit = totalCredit.plus(c);
    out.push({ accountId: l.accountId, partnerId: l.partnerId ?? null, debit: fmt(d), credit: fmt(c) });
  }
  return { lines: out, totalDebit, totalCredit, difference: totalDebit.minus(totalCredit) };
}

/** Дт ≠ Кт үеийн монгол тайлбар (зөрүүг харуулна) */
export function openingImbalanceMessage(o: NormalizedOpening): string {
  return (
    `Эхний үлдэгдэл тэнцэхгүй байна: дебит ${formatMoney(fmt(o.totalDebit))}, кредит ${formatMoney(fmt(o.totalCredit))}, ` +
    `зөрүү ${formatMoney(fmt(o.difference.abs()))} (${o.difference.gt(0) ? 'дебит илүү' : 'кредит илүү'})`
  );
}
