import Decimal from 'decimal.js';
import { carryForwardLines, closingEntryLines, summarizePl } from './closing';

const pl = (code: string, type: 'revenue' | 'expense', balance: string) => ({
  accountId: code,
  accountCode: code,
  accountName: `Данс ${code}`,
  type,
  balance,
});
const sum = (ls: { debit: string; credit: string }[], k: 'debit' | 'credit') => ls.reduce((a, l) => a.plus(l[k]), new Decimal(0)).toFixed(2);

describe('summarizePl', () => {
  it('totals revenue (credit) and expense (debit), skips zero balances', () => {
    const s = summarizePl([pl('6101', 'revenue', '-1000000'), pl('7101', 'expense', '300000'), pl('7201', 'expense', '0'), pl('6301', 'revenue', '50')]);
    expect(s).toMatchObject({ totalRevenue: '999950.00', totalExpense: '300000.00', netProfit: '699950.00' });
    expect(s.lines.map((l) => l.accountCode)).toEqual(['6101', '7101', '6301']);
  });
});

describe('closingEntryLines', () => {
  it('zeroes every P&L account and books profit to current earnings (credit)', () => {
    const lines = closingEntryLines(summarizePl([pl('6101', 'revenue', '-1000000'), pl('7101', 'expense', '300000')]), '5302');
    expect(lines).toEqual([
      expect.objectContaining({ accountId: '6101', debit: '1000000.00', credit: '0.00' }),
      expect.objectContaining({ accountId: '7101', debit: '0.00', credit: '300000.00' }),
      expect.objectContaining({ accountId: '5302', debit: '0.00', credit: '700000.00' }),
    ]);
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  it('books a loss to current earnings (debit); no earnings line when net is zero', () => {
    const loss = closingEntryLines(summarizePl([pl('6101', 'revenue', '-100'), pl('7101', 'expense', '250')]), '5302');
    expect(loss.at(-1)).toMatchObject({ accountId: '5302', debit: '150.00', credit: '0.00' });
    expect(sum(loss, 'debit')).toBe(sum(loss, 'credit'));
    const even = closingEntryLines(summarizePl([pl('6101', 'revenue', '-100'), pl('7101', 'expense', '100')]), '5302');
    expect(even.map((l) => l.accountId)).toEqual(['6101', '7101']);
  });
});

describe('carryForwardLines', () => {
  it('moves a credit (profit) balance from 5302 to 5301 and a debit (loss) balance the other way', () => {
    expect(carryForwardLines('-700000', '5302', '5301')).toEqual([
      expect.objectContaining({ accountId: '5302', debit: '700000.00' }),
      expect.objectContaining({ accountId: '5301', credit: '700000.00' }),
    ]);
    expect(carryForwardLines('150', '5302', '5301')).toEqual([
      expect.objectContaining({ accountId: '5301', debit: '150.00' }),
      expect.objectContaining({ accountId: '5302', credit: '150.00' }),
    ]);
    expect(carryForwardLines('0', '5302', '5301')).toEqual([]);
  });
});
