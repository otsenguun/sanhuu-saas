import { availableCash, buildDocumentLines, buildTransferLines } from './cash-rules';

describe('buildDocumentLines', () => {
  it('receipt: Дт cash, Кт counter (partner on the counter line)', () => {
    expect(
      buildDocumentLines({ type: 'receipt', cashAccountId: 'cash', counterAccountId: 'ar', amount: '1500.5', partnerId: 'p1' }),
    ).toEqual([
      { accountId: 'cash', debit: '1500.50', credit: '0.00', partnerId: null },
      { accountId: 'ar', debit: '0.00', credit: '1500.50', partnerId: 'p1' },
    ]);
  });

  it('payment: Дт counter, Кт cash', () => {
    expect(buildDocumentLines({ type: 'payment', cashAccountId: 'cash', counterAccountId: 'ap', amount: '99.99' })).toEqual([
      { accountId: 'ap', debit: '99.99', credit: '0.00', partnerId: null },
      { accountId: 'cash', debit: '0.00', credit: '99.99', partnerId: null },
    ]);
  });

  it('rejects non-positive amounts', () => {
    expect(() => buildDocumentLines({ type: 'payment', cashAccountId: 'c', counterAccountId: 'x', amount: '0' })).toThrow();
  });
});

describe('buildTransferLines', () => {
  it('Дт to, Кт from', () => {
    expect(buildTransferLines({ fromAccountId: 'cash', toAccountId: 'bank', amount: '10' })).toEqual([
      { accountId: 'bank', debit: '10.00', credit: '0.00', partnerId: null },
      { accountId: 'cash', debit: '0.00', credit: '10.00', partnerId: null },
    ]);
  });
});

describe('availableCash', () => {
  it('is the balance at the date when nothing happens later', () => {
    expect(availableCash('1000', []).toFixed(2)).toBe('1000.00');
  });

  it('is limited by the lowest later end-of-day balance', () => {
    // 1000 at date, +200 next day, -900 the day after → running 1200, 300 → min 300
    expect(availableCash('1000', ['200', '-900']).toFixed(2)).toBe('300.00');
  });

  it('later receipts do not increase what is available on the date', () => {
    expect(availableCash('100.10', ['500']).toFixed(2)).toBe('100.10');
  });

  it('can be negative when the books already are', () => {
    expect(availableCash('-5', []).toFixed(2)).toBe('-5.00');
  });
});
