import { withRunningBalance } from './general-ledger';

describe('withRunningBalance', () => {
  it('debit-normal account: + debit − credit from opening', () => {
    const r = withRunningBalance('debit', '100.00', [
      { debit: '50.00', credit: '0' },
      { debit: '0', credit: '30.10' },
      { debit: '0', credit: '200' },
    ]);
    expect(r.lines.map((l) => l.balance)).toEqual(['150.00', '119.90', '-80.10']);
    expect(r.closingBalance).toBe('-80.10');
    expect(r.lines[2]).toMatchObject({ debit: '0.00', credit: '200.00' });
  });

  it('credit-normal account: + credit − debit', () => {
    const r = withRunningBalance('credit', '0', [
      { debit: '0', credit: '1000' },
      { debit: '250.55', credit: '0' },
    ]);
    expect(r.lines.map((l) => l.balance)).toEqual(['1000.00', '749.45']);
    expect(r.closingBalance).toBe('749.45');
  });

  it('no movements → closing = opening', () => {
    expect(withRunningBalance('debit', '42.5', []).closingBalance).toBe('42.50');
  });
});
