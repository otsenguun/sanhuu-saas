import { describe, expect, it } from 'vitest';
import type { CashBankAccount } from '@sanhuu/shared';
import { draftFromDocument, mntFromCurrency, toCashDocumentInput, validateCashDocDraft } from './cash-document-form';
import { emptyLine, toJournalLineInputs, validateLines } from './journal-lines';

const usdBank = { id: 'cba', accountId: 'acc-usd', isActive: true, currency: 'USD', kind: 'bank' } as unknown as CashBankAccount;

describe('cash document in currency', () => {
  const draft = draftFromDocument(null, {
    cashBankAccountId: 'cba',
    date: '2026-01-25',
    counterAccountId: 'rev',
    description: 'USD орлого',
    amountCurrency: '500',
    rate: '3410.5',
  });

  it('computes MNT = amount × rate (half-up, 2 places)', () => {
    expect(mntFromCurrency('500', '3410.5').toFixed(2)).toBe('1705250.00');
    expect(mntFromCurrency('0.01', '3400.125').toFixed(2)).toBe('34.00');
    expect(mntFromCurrency('10', '').toFixed(2)).toBe('0.00');
  });

  it('requires currency amount and rate instead of MNT amount on currency accounts', () => {
    const ctx = {
      templates: [],
      accounts: [{ id: 'rev', isGroup: false, isActive: true }] as never,
      cashAccounts: [usdBank],
    };
    expect(validateCashDocDraft(draft, ctx)).toEqual({});
    const errs = validateCashDocDraft({ ...draft, amountCurrency: '', rate: 'abc' }, ctx);
    expect(Object.keys(errs).sort()).toEqual(['amountCurrency', 'rate']);
  });

  it('sends amountCurrency, rate and computed amount', () => {
    expect(toCashDocumentInput(draft, 'USD')).toMatchObject({ amount: '1705250.00', amountCurrency: '500.00', rate: '3410.5' });
    expect(toCashDocumentInput({ ...draft, amount: '10' }, null)).not.toHaveProperty('amountCurrency');
  });
});

describe('journal lines in currency', () => {
  const currencyOf = (id: string) => (id === 'usd' ? 'USD' : null);
  const lines = [emptyLine({ accountId: 'usd', debit: '3400000' }), emptyLine({ accountId: 'rev', credit: '3400000' })];

  it('requires a currency amount on currency-account lines', () => {
    const v = validateLines(lines, () => true, currencyOf);
    expect(v.lineErrors[lines[0].key]).toContain('USD');
    expect(validateLines([{ ...lines[0], amountCurrency: '1000' }, lines[1]], () => true, currencyOf).canSubmit).toBe(true);
  });

  it('adds currency fields only to currency-account lines', () => {
    const out = toJournalLineInputs([{ ...lines[0], amountCurrency: '1000' }, lines[1]], currencyOf);
    expect(out[0]).toMatchObject({ currency: 'USD', amountCurrency: '1000.00' });
    expect(out[1]).not.toHaveProperty('currency');
  });
});
