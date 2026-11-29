import type { CashBankKind, CashDocType } from '@sanhuu/shared';

/** Мөнгөн баримтын цуврал: КО/КЗ — кассын орлого/зарлага, БО/БЗ — банкны (харилцах) орлого/зарлага */
export const CASH_DOC_SERIES: Record<CashBankKind, Record<CashDocType, string>> = {
  cash: { receipt: 'КО', payment: 'КЗ' },
  bank: { receipt: 'БО', payment: 'БЗ' },
};

export function seriesFor(kind: CashBankKind, type: CashDocType): string {
  return CASH_DOC_SERIES[kind][type];
}

/** "КО-2026-000001" — компани × цуврал × он тутамд завсаргүй */
export function formatCashDocNumber(series: string, year: number, seq: number): string {
  if (!Object.values(CASH_DOC_SERIES).some((s) => Object.values(s).includes(series))) {
    throw new Error(`Invalid series: ${series}`);
  }
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new Error(`Invalid year: ${year}`);
  if (!Number.isInteger(seq) || seq < 1) throw new Error(`Invalid sequence: ${seq}`);
  return `${series}-${year}-${String(seq).padStart(6, '0')}`;
}
