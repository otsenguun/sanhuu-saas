import { describe, expect, it } from 'vitest';
import type { Account } from '@sanhuu/shared';
import { computeGeneralLedger, computeTrialBalance, formatEntryNumber, type LedgerLine } from './ledger-logic';
import { searchWithAncestors } from '@/lib/account-tree';

const acc = (id: string, code: string, patch: Partial<Account> = {}): Account => ({
  id,
  code,
  name: `Данс ${code}`,
  type: 'asset',
  normalBalance: 'debit',
  parentId: null,
  isGroup: false,
  isActive: true,
  partnerLedger: null,
  ...patch,
});

// 100 (бүлэг) -> 110 (бүлэг) -> 1101, 1102;  100 -> 1201;  500 (бүлэг) -> 5101 (кредит)
const accounts: Account[] = [
  acc('g100', '100', { isGroup: true }),
  acc('g110', '110', { isGroup: true, parentId: 'g100' }),
  acc('a1101', '1101', { parentId: 'g110' }),
  acc('a1102', '1102', { parentId: 'g110' }),
  acc('a1201', '1201', { parentId: 'g100' }),
  acc('g500', '500', { isGroup: true, type: 'equity', normalBalance: 'credit' }),
  acc('a5101', '5101', { parentId: 'g500', type: 'equity', normalBalance: 'credit' }),
];

let seq = 0;
const line = (date: string, accountId: string, debit: string, credit: string): LedgerLine => ({
  entryId: `e${seq}`,
  entryNumber: formatEntryNumber(2026, ++seq),
  date,
  postSeq: seq,
  lineNo: 1,
  accountId,
  debit,
  credit,
  description: 'тест',
});

const lines: LedgerLine[] = [
  // Өмнөх үе: капитал 1000 касс руу
  line('2026-01-05', 'a1101', '1000.00', '0.00'),
  line('2026-01-05', 'a5101', '0.00', '1000.00'),
  // Тайлант үе: кассаас банк руу 300.50, банкнаас авлага 1200 (банк сөрөг үлдэгдэлтэй болно)
  line('2026-02-10', 'a1102', '300.50', '0.00'),
  line('2026-02-10', 'a1101', '0.00', '300.50'),
  line('2026-02-20', 'a1201', '1200.00', '0.00'),
  line('2026-02-20', 'a1102', '0.00', '1200.00'),
  // Хугацааны дараа — тооцохгүй
  line('2026-03-01', 'a1101', '999.00', '0.00'),
];

describe('computeTrialBalance', () => {
  const tb = computeTrialBalance(accounts, lines, '2026-02-01', '2026-02-28');
  const row = (id: string) => tb.rows.find((r) => r.accountId === id)!;

  it('orders rows as a tree with levels', () => {
    expect(tb.rows.map((r) => `${r.level}:${r.code}`)).toEqual(['0:100', '1:110', '2:1101', '2:1102', '1:1201', '0:500', '1:5101']);
  });

  it('splits leaf opening/period/closing balances into debit/credit columns', () => {
    expect(row('a1101')).toMatchObject({
      openingDebit: '1000.00',
      openingCredit: '0.00',
      periodDebit: '0.00',
      periodCredit: '300.50',
      closingDebit: '699.50',
      closingCredit: '0.00',
    });
    // Сөрөг (кредит) үлдэгдэл
    expect(row('a1102')).toMatchObject({ periodDebit: '300.50', periodCredit: '1200.00', closingDebit: '0.00', closingCredit: '899.50' });
    expect(row('a5101')).toMatchObject({ openingCredit: '1000.00', closingCredit: '1000.00' });
  });

  it('rolls group rows up column by column', () => {
    expect(row('g110')).toMatchObject({
      openingDebit: '1000.00',
      periodDebit: '300.50',
      periodCredit: '1500.50',
      closingDebit: '699.50',
      closingCredit: '899.50',
    });
    expect(row('g100')).toMatchObject({ closingDebit: '1899.50', closingCredit: '899.50', periodDebit: '1500.50', periodCredit: '1500.50' });
    expect(row('g100').isGroup).toBe(true);
  });

  it('totals only leaf rows and balances', () => {
    expect(tb.totals).toEqual({
      openingDebit: '1000.00',
      openingCredit: '1000.00',
      periodDebit: '1500.50',
      periodCredit: '1500.50',
      closingDebit: '1899.50',
      closingCredit: '1899.50',
    });
  });
});

describe('computeGeneralLedger', () => {
  it('computes opening, running and closing balance in the normal direction', () => {
    const cash = accounts.find((a) => a.id === 'a1101')!;
    const gl = computeGeneralLedger(cash, new Set([cash.id]), lines, '2026-02-01', '2026-03-31');
    expect(gl.openingBalance).toBe('1000.00');
    expect(gl.lines.map((l) => l.balance)).toEqual(['699.50', '1698.50']);
    expect(gl.closingBalance).toBe('1698.50');
  });

  it('uses credit-normal sign for equity accounts', () => {
    const capital = accounts.find((a) => a.id === 'a5101')!;
    const gl = computeGeneralLedger(capital, new Set([capital.id]), lines, '2026-01-01', '2026-12-31');
    expect(gl.openingBalance).toBe('0.00');
    expect(gl.lines[0].balance).toBe('1000.00');
  });
});

describe('searchWithAncestors', () => {
  it('keeps matching accounts and their parents', () => {
    expect([...searchWithAncestors(accounts, '1102')].sort()).toEqual(['a1102', 'g100', 'g110'].sort());
  });
});
