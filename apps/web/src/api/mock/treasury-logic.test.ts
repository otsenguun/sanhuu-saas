import { describe, expect, it } from 'vitest';
import type { Account, CashBankAccount } from '@sanhuu/shared';
import { computePartnerBalances, type LedgerLine } from './ledger-logic';
import { cashDocPrefix, computeCashBook, formatCashDocNumber, type CashBookSourceLine } from './treasury-logic';

const CASH: CashBankAccount = {
  id: 'cb-1',
  kind: 'cash',
  name: 'Касс',
  accountId: 'acc-cash',
  accountCode: '1101',
  accountName: 'Касс',
  bankName: null,
  bankAccountNumber: null,
  isActive: true,
  balance: '0.00',
};

let seq = 0;
const line = (date: string, accountId: string, debit: string, credit: string, extra: Partial<CashBookSourceLine> = {}): CashBookSourceLine => ({
  entryId: `e${++seq}`,
  entryNumber: `ЖБ-2026-${String(seq).padStart(6, '0')}`,
  date,
  postSeq: seq,
  lineNo: 1,
  accountId,
  debit,
  credit,
  description: 'тест',
  documentId: null,
  documentNumber: null,
  partnerName: null,
  ...extra,
});

describe('cash document numbering', () => {
  it('uses КО/КЗ/БО/БЗ prefixes with a 6-digit sequence', () => {
    expect(formatCashDocNumber(cashDocPrefix('cash', 'receipt'), 2026, 1)).toBe('КО-2026-000001');
    expect(formatCashDocNumber(cashDocPrefix('cash', 'payment'), 2026, 12)).toBe('КЗ-2026-000012');
    expect(cashDocPrefix('bank', 'receipt')).toBe('БО');
    expect(cashDocPrefix('bank', 'payment')).toBe('БЗ');
  });
});

describe('computeCashBook', () => {
  it('carries the opening balance into a running balance, ignoring other accounts and later dates', () => {
    const lines = [
      line('2026-10-31', 'acc-cash', '1000.00', '0.00'),
      line('2026-11-02', 'acc-cash', '0.00', '300.50'),
      line('2026-11-02', 'acc-other', '999.00', '0.00'),
      line('2026-11-01', 'acc-cash', '200.00', '0.00', { documentId: 'd1', documentNumber: 'КО-2026-000001', partnerName: 'Х' }),
      line('2026-12-01', 'acc-cash', '5000.00', '0.00'),
    ];
    const book = computeCashBook(CASH, lines, '2026-11-01', '2026-11-30');
    expect(book.openingBalance).toBe('1000.00');
    expect(book.lines.map((l) => [l.date, l.receipt, l.payment, l.balance])).toEqual([
      ['2026-11-01', '200.00', '0.00', '1200.00'],
      ['2026-11-02', '0.00', '300.50', '899.50'],
    ]);
    expect(book.lines[0]).toMatchObject({ documentNumber: 'КО-2026-000001', partnerName: 'Х' });
    expect(book.totalReceipt).toBe('200.00');
    expect(book.totalPayment).toBe('300.50');
    expect(book.closingBalance).toBe('899.50');
  });
});

describe('computePartnerBalances', () => {
  const accounts: Account[] = [
    { id: 'g120', code: '120', name: 'Авлага', type: 'asset', normalBalance: 'debit', parentId: null, isGroup: true, isActive: true, partnerLedger: null },
    { id: 'a1201', code: '1201', name: 'Дансны авлага', type: 'asset', normalBalance: 'debit', parentId: 'g120', isGroup: false, isActive: true, partnerLedger: 'receivable' },
    { id: 'a3101', code: '3101', name: 'Дансны өглөг', type: 'liability', normalBalance: 'credit', parentId: null, isGroup: false, isActive: true, partnerLedger: 'payable' },
  ];
  const partners = [
    { id: 'p1', name: 'Бат ХХК', registrationNumber: '1111111' },
    { id: 'p2', name: 'Анар ХХК', registrationNumber: null },
  ];
  const l = (date: string, accountId: string, partnerId: string | null, debit: string, credit: string): LedgerLine => ({
    ...line(date, accountId, debit, credit),
    partnerId,
  });
  const lines: LedgerLine[] = [
    l('2026-01-10', 'a1201', 'p1', '500.00', '0.00'),
    l('2026-02-05', 'a1201', 'p1', '0.00', '200.00'),
    l('2026-02-06', 'a1201', 'p2', '300.00', '0.00'),
    l('2026-01-15', 'a3101', 'p1', '0.00', '1000.00'),
    // Эхний үлдэгдэл 0, гүйлгээгүй → гарахгүй
    l('2026-01-01', 'a3101', 'p2', '0.00', '50.00'),
    l('2026-01-02', 'a3101', 'p2', '50.00', '0.00'),
    // Харилцагчгүй мөр тооцогдохгүй
    l('2026-02-01', 'a1201', null, '9999.00', '0.00'),
  ];

  it('splits opening, period and closing per account × partner, sorted by code then name', () => {
    const r = computePartnerBalances(accounts, partners, lines, { from: '2026-02-01', to: '2026-02-28' });
    expect(r.rows.map((x) => `${x.accountCode}:${x.partnerName}`)).toEqual(['1201:Анар ХХК', '1201:Бат ХХК', '3101:Бат ХХК']);
    expect(r.rows[1]).toMatchObject({
      openingDebit: '500.00',
      periodCredit: '200.00',
      closingDebit: '300.00',
      closingCredit: '0.00',
      registrationNumber: '1111111',
    });
    expect(r.rows[2]).toMatchObject({ openingCredit: '1000.00', closingCredit: '1000.00', periodDebit: '0.00' });
    expect(r.totals).toMatchObject({ openingDebit: '500.00', openingCredit: '1000.00', closingDebit: '600.00', closingCredit: '1000.00' });
  });

  it('filters by a group account (descendants) and by partner', () => {
    const byGroup = computePartnerBalances(accounts, partners, lines, { from: '2026-02-01', to: '2026-02-28', accountId: 'g120' });
    expect(byGroup.rows.every((x) => x.accountCode === '1201')).toBe(true);
    const byPartner = computePartnerBalances(accounts, partners, lines, { from: '2026-01-01', to: '2026-12-31', partnerId: 'p2' });
    expect(byPartner.rows.map((x) => x.accountCode)).toEqual(['1201', '3101']);
    expect(byPartner.rows[1]).toMatchObject({ periodDebit: '50.00', periodCredit: '50.00', closingCredit: '0.00' });
  });
});
