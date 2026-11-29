import { checkBalance, netToSides, signedBalance, swapSides } from './money';

describe('checkBalance', () => {
  it('accepts a balanced entry and returns exact totals', () => {
    const r = checkBalance([
      { debit: '0.10', credit: '0' },
      { debit: '0.20', credit: '0' },
      { debit: '0', credit: '0.30' },
    ]);
    // 0.1 + 0.2 !== 0.3 in floats — decimal.js must get this right
    expect(r).toEqual({ ok: true, totalDebit: '0.30', totalCredit: '0.30', errors: [] });
  });

  it('rejects unbalanced entries', () => {
    const r = checkBalance([
      { debit: '100.00', credit: '0' },
      { debit: '0', credit: '99.99' },
    ]);
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toContain('тэнцэхгүй');
  });

  it('rejects lines with both or neither side', () => {
    expect(
      checkBalance([
        { debit: '10', credit: '10' },
        { debit: '0', credit: '0' },
      ]).ok,
    ).toBe(false);
  });

  it('rejects negative amounts, too many decimals, single line, zero total', () => {
    expect(
      checkBalance([
        { debit: '-5', credit: '0' },
        { debit: '0', credit: '-5' },
      ]).ok,
    ).toBe(false);
    expect(
      checkBalance([
        { debit: '1.005', credit: '0' },
        { debit: '0', credit: '1.005' },
      ]).ok,
    ).toBe(false);
    expect(checkBalance([{ debit: '5', credit: '0' }]).ok).toBe(false);
    expect(checkBalance([]).ok).toBe(false);
  });

  it('handles very large amounts without precision loss', () => {
    const r = checkBalance([
      { debit: '99999999999999999.99', credit: '0' },
      { debit: '0', credit: '99999999999999999.98' },
      { debit: '0', credit: '0.01' },
    ]);
    expect(r.ok).toBe(true);
    expect(r.totalDebit).toBe('99999999999999999.99');
  });
});

describe('netToSides', () => {
  it('puts net debit on debit side', () => expect(netToSides('150', '50')).toEqual({ debit: '100.00', credit: '0.00' }));
  it('puts net credit on credit side', () => expect(netToSides('50', '150.5')).toEqual({ debit: '0.00', credit: '100.50' }));
  it('zero stays zero', () => expect(netToSides('10', '10')).toEqual({ debit: '0.00', credit: '0.00' }));
});

describe('signedBalance / swapSides', () => {
  it('follows normal balance direction', () => {
    expect(signedBalance('debit', '100', '30').toFixed(2)).toBe('70.00');
    expect(signedBalance('credit', '100', '30').toFixed(2)).toBe('-70.00');
  });
  it('swaps debit and credit, keeps other fields', () => {
    expect(swapSides({ accountId: 'a', debit: '5.00', credit: '0.00' })).toEqual({
      accountId: 'a',
      debit: '0.00',
      credit: '5.00',
    });
  });
});
