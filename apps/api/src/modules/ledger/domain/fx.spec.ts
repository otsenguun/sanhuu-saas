import Decimal from 'decimal.js';
import { computeFxRevaluation, type FxBalance, fxEntryLines } from './fx';

const bal = (p: Partial<FxBalance> & Pick<FxBalance, 'balanceCurrency' | 'balanceMnt'>): FxBalance => ({
  accountId: 'acc',
  accountCode: '1104',
  accountName: 'Харилцах USD',
  partnerId: null,
  partnerName: null,
  currency: 'USD',
  ...p,
});

describe('computeFxRevaluation', () => {
  it('asset: rate up → gain; rate down → loss', () => {
    const r = computeFxRevaluation(
      [bal({ balanceCurrency: '1500', balanceMnt: '5105000' }), bal({ accountId: 'b', balanceCurrency: '100', balanceMnt: '360000' })],
      new Map([['USD', '3500']]),
    );
    expect(r.rows.map((x) => x.difference)).toEqual(['145000.00', '-10000.00']);
    expect(r.totalGain).toBe('145000.00');
    expect(r.totalLoss).toBe('10000.00');
  });

  it('liability (credit balance): rate up → loss', () => {
    const r = computeFxRevaluation([bal({ balanceCurrency: '-1000', balanceMnt: '-3400000' })], new Map([['USD', '3450']]));
    expect(r.rows[0]).toMatchObject({ revaluedMnt: '-3450000.00', difference: '-50000.00' });
    expect(r.totalLoss).toBe('50000.00');
  });

  it('rounds half-up to 2 places, skips zero differences and reports missing rates', () => {
    const r = computeFxRevaluation(
      [
        bal({ balanceCurrency: '0.01', balanceMnt: '0' }),
        bal({ accountId: 'same', balanceCurrency: '10', balanceMnt: '34000' }),
        bal({ accountId: 'eur', currency: 'EUR', balanceCurrency: '5', balanceMnt: '18000' }),
      ],
      new Map([['USD', '3400.125']]),
    );
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0].revaluedMnt).toBe('34.00');
    expect(r.rows[1]).toMatchObject({ accountId: 'same', revaluedMnt: '34001.25', difference: '1.25' });
    expect(r.missingRates).toEqual(['EUR']);
  });

  it('fully revalued balance (cumulative) → nothing to do', () => {
    const r = computeFxRevaluation([bal({ balanceCurrency: '1500', balanceMnt: '5250000' })], new Map([['USD', '3500']]));
    expect(r.rows).toEqual([]);
  });
});

describe('fxEntryLines', () => {
  it('balances: per-account differences against gain (Кт) and loss (Дт) accounts, currency amount 0', () => {
    const r = computeFxRevaluation(
      [
        bal({ balanceCurrency: '1500', balanceMnt: '5105000' }),
        bal({ accountId: 'rec', partnerId: 'p1', balanceCurrency: '100', balanceMnt: '360000' }),
      ],
      new Map([['USD', '3500']]),
    );
    const lines = fxEntryLines(r, 'gain', 'loss');
    const sum = (k: 'debit' | 'credit') => lines.reduce((a, l) => a.plus(l[k]), new Decimal(0)).toFixed(2);
    expect(sum('debit')).toBe(sum('credit'));
    expect(lines.find((l) => l.accountId === 'rec')).toMatchObject({ credit: '10000.00', partnerId: 'p1', currency: 'USD', amountCurrency: '0.00' });
    expect(lines.find((l) => l.accountId === 'gain')).toMatchObject({ credit: '145000.00', currency: null });
    expect(lines.find((l) => l.accountId === 'loss')).toMatchObject({ debit: '10000.00' });
  });
});
