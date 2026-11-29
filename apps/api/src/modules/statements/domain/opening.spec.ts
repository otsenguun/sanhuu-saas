import { normalizeOpeningLines, openingImbalanceMessage } from './opening';

const uuidA = '11111111-1111-4111-8111-111111111111';
const uuidB = '22222222-2222-4222-8222-222222222222';
const uuidP = '33333333-3333-4333-8333-333333333333';

describe('opening balance lines', () => {
  it('drops all-zero lines, keeps partners and totals with decimal precision', () => {
    const o = normalizeOpeningLines([
      { accountId: uuidA, debit: '1000.10', credit: '0' },
      { accountId: uuidB, debit: '0.00', credit: '0.00' },
      { accountId: uuidB, partnerId: uuidP, debit: '0', credit: '1000.1' },
    ]);
    expect(o.lines).toEqual([
      { accountId: uuidA, partnerId: null, debit: '1000.10', credit: '0.00' },
      { accountId: uuidB, partnerId: uuidP, debit: '0.00', credit: '1000.10' },
    ]);
    expect(o.totalDebit.toFixed(2)).toBe('1000.10');
    expect(o.difference.isZero()).toBe(true);
  });

  it('explains an imbalance in Mongolian with the difference', () => {
    const o = normalizeOpeningLines([
      { accountId: uuidA, debit: '1500000.00', credit: '0' },
      { accountId: uuidB, debit: '0', credit: '1400000.50' },
    ]);
    expect(o.difference.toFixed(2)).toBe('99999.50');
    expect(openingImbalanceMessage(o)).toBe(
      'Эхний үлдэгдэл тэнцэхгүй байна: дебит 1,500,000.00, кредит 1,400,000.50, зөрүү 99,999.50 (дебит илүү)',
    );
    const credit = normalizeOpeningLines([
      { accountId: uuidA, debit: '1', credit: '0' },
      { accountId: uuidB, debit: '0', credit: '3' },
    ]);
    expect(openingImbalanceMessage(credit)).toMatch(/зөрүү 2\.00 \(кредит илүү\)$/);
  });

  it('an empty or all-zero list means "no opening balances"', () => {
    expect(normalizeOpeningLines([]).lines).toEqual([]);
    expect(normalizeOpeningLines([{ accountId: uuidA, debit: '0', credit: '0' }]).lines).toEqual([]);
  });
});
