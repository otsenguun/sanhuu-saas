import { describe, expect, it } from 'vitest';
import {
  balancingAmount,
  computeLineTotals,
  emptyLine,
  toJournalLineInputs,
  validateLines,
} from './journal-lines';
import { normalizeMoneyInput, sanitizeMoneyInput } from './money-input';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

describe('computeLineTotals', () => {
  it('sums debit/credit without float errors', () => {
    const t = computeLineTotals([
      emptyLine({ accountId: A, debit: '0.1' }),
      emptyLine({ accountId: A, debit: '0.2' }),
      emptyLine({ accountId: B, credit: '0.3' }),
    ]);
    expect(t).toEqual({ totalDebit: '0.30', totalCredit: '0.30', difference: '0.00', isBalanced: true });
  });

  it('reports signed difference and treats zero totals as unbalanced', () => {
    expect(computeLineTotals([emptyLine({ debit: '1,000.50' }), emptyLine({ credit: '400' })]).difference).toBe('600.50');
    expect(computeLineTotals([emptyLine(), emptyLine()]).isBalanced).toBe(false);
  });
});

describe('validateLines', () => {
  it('accepts a balanced entry and ignores blank rows', () => {
    const v = validateLines([
      emptyLine({ accountId: A, debit: '1500' }),
      emptyLine({ accountId: B, credit: '1000' }),
      emptyLine({ accountId: C, credit: '500' }),
      emptyLine(),
    ]);
    expect(v.canSubmit).toBe(true);
    expect(v.formError).toBeNull();
  });

  it('flags lines without account, with both sides, or non-postable accounts', () => {
    const noAccount = emptyLine({ debit: '10' });
    const both = emptyLine({ accountId: A, debit: '10', credit: '10' });
    const group = emptyLine({ accountId: C, credit: '10' });
    const v = validateLines([noAccount, both, group], (id) => id !== C);
    expect(Object.keys(v.lineErrors).sort()).toEqual([noAccount.key, both.key, group.key].sort());
    expect(v.canSubmit).toBe(false);
  });

  it('requires two lines and equal totals', () => {
    expect(validateLines([emptyLine({ accountId: A, debit: '10' })]).formError).toBe('Хамгийн багадаа 2 мөр оруулна уу');
    const v = validateLines([emptyLine({ accountId: A, debit: '10' }), emptyLine({ accountId: B, credit: '9.99' })]);
    expect(v.formError).toBe('Дебит, кредитийн нийлбэр тэнцүү биш байна');
  });
});

describe('balancingAmount / toJournalLineInputs', () => {
  it('returns the side and amount needed to balance', () => {
    expect(balancingAmount([emptyLine({ debit: '100' }), emptyLine({ credit: '40.25' })])).toEqual({ side: 'credit', amount: '59.75' });
    expect(balancingAmount([emptyLine({ credit: '5' })])).toEqual({ side: 'debit', amount: '5.00' });
    expect(balancingAmount([emptyLine({ debit: '5' }), emptyLine({ credit: '5' })])).toBeNull();
  });

  it('maps draft lines to contract inputs with 2-decimal strings', () => {
    const out = toJournalLineInputs([
      emptyLine({ accountId: A, debit: '1234.5', description: '  Бараа  ' }),
      emptyLine(),
      emptyLine({ accountId: B, credit: '1,234.50' }),
    ]);
    expect(out).toEqual([
      { accountId: A, debit: '1234.50', credit: '0.00', description: 'Бараа' },
      { accountId: B, debit: '0.00', credit: '1234.50' },
    ]);
  });
});

describe('money input helpers', () => {
  it('sanitizes typed text', () => {
    expect(sanitizeMoneyInput('1,234.5')).toBe('1234.5');
    expect(sanitizeMoneyInput('12.345')).toBeNull();
    expect(sanitizeMoneyInput('-5')).toBeNull();
    expect(sanitizeMoneyInput('abc')).toBeNull();
    expect(sanitizeMoneyInput('')).toBe('');
  });

  it('normalizes on blur', () => {
    expect(normalizeMoneyInput('12.')).toBe('12.00');
    expect(normalizeMoneyInput('0')).toBe('');
    expect(normalizeMoneyInput('.5')).toBe('0.50');
  });
});
