import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, FinancialPositionReport, StatementRow } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { comparativeRange, previousFiscalYearEnd } from './statements-logic';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

const expectApiError = async (p: Promise<unknown>, status: number) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiRequestError);
  expect((err as ApiRequestError).status).toBe(status);
};

const row = (rows: StatementRow[], code: string) => rows.find((r) => r.code === code)!;
const cash = (fp: FinancialPositionReport) => row(fp.rows, 'BS_CASH');

let regSeq = 7000000;

describe('mock statements', () => {
  let api: ApiClient;
  let byCode: (code: string) => string;

  /** Шинэ (хоосон, бүх үе нээлттэй) компани — эзэмшигчээр */
  async function freshCompany() {
    const c = await api.createCompany({
      name: 'Тест Санхүү ХХК',
      registrationNumber: String(regSeq++),
      isVatPayer: false,
      fiscalYearStartMonth: 1,
      startYear: 2026,
    });
    companyStore.set(c.id);
    await loadAccounts();
  }

  async function loadAccounts() {
    const accounts = await api.listAccounts();
    byCode = (code: string) => accounts.find((a: Account) => a.code === code)!.id;
  }

  async function post(date: string, lines: [code: string, debit: string, credit: string][]) {
    const e = await api.createJournalEntry({
      date,
      description: 'Тест',
      lines: lines.map(([code, debit, credit]) => ({ accountId: byCode(code), debit, credit })),
    });
    return api.postJournalEntry(e.id);
  }

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
  });

  it('seeded demo company: СБТ balances, comparative = previous fiscal year end, profit equals ОДТ net profit', async () => {
    const demo = (await api.listCompanies()).find((c) => c.role === 'owner')!;
    companyStore.set(demo.id);
    const fp = await api.getFinancialPosition({ date: '2026-12-31' });
    expect(fp.comparativeDate).toBe('2025-12-31');
    expect(fp.unmapped).toEqual([]);
    expect(fp.balanced).toBe(true);
    expect(fp.difference).toEqual({ current: '0.00', comparative: '0.00' });
    expect(fp.totalAssets.current).toBe(fp.totalLiabilitiesAndEquity.current);
    const is = await api.getIncomeStatement({ from: '2026-01-01', to: '2026-12-31' });
    expect(is.comparativeFrom).toBe('2025-01-01');
    expect(is.comparativeTo).toBe('2025-12-31');
    expect(fp.unclosedProfit.current).toBe(is.netProfit.current);
  });

  it('rolls unclosed profit into retained earnings and computes ОДТ subtotals', async () => {
    await freshCompany();
    await post('2026-02-01', [
      ['1101', '1000000.00', '0.00'],
      ['5101', '0.00', '1000000.00'],
    ]);
    await post('2026-03-01', [
      ['1101', '300000.00', '0.00'],
      ['6101', '0.00', '300000.00'],
    ]);
    await post('2026-03-15', [
      ['7103', '100000.00', '0.00'],
      ['1101', '0.00', '100000.00'],
    ]);
    const fp = await api.getFinancialPosition({ date: '2026-12-31' });
    expect(cash(fp).current).toBe('1200000.00');
    expect(row(fp.rows, 'BS_SHARE_CAPITAL').current).toBe('1000000.00');
    expect(fp.unclosedProfit.current).toBe('200000.00');
    expect(row(fp.rows, 'BS_RETAINED_EARNINGS').current).toBe('200000.00');
    expect(row(fp.rows, 'BS_TOTAL_EQUITY').current).toBe('1200000.00');
    expect(row(fp.rows, 'BS_H_ASSETS').current).toBeNull();
    expect(fp.balanced).toBe(true);

    const is = await api.getIncomeStatement({ from: '2026-03-01', to: '2026-03-31' });
    expect(is.comparativeFrom).toBe('2026-02-01');
    expect(is.comparativeTo).toBe('2026-02-28');
    expect(row(is.rows, 'IS_REVENUE').current).toBe('300000.00');
    expect(row(is.rows, 'IS_ADMIN_EXPENSES').current).toBe('100000.00');
    expect(row(is.rows, 'IS_GROSS_PROFIT').current).toBe('300000.00');
    expect(is.netProfit).toEqual({ current: '200000.00', comparative: '0.00' });
  });

  it('reports unmapped accounts (unbalanced) until mapped to a compatible line', async () => {
    await freshCompany();
    const acc = await api.createAccount({ code: '9001', name: 'Холбоогүй хөрөнгө', type: 'asset', isGroup: false, partnerLedger: null });
    await loadAccounts();
    await post('2026-02-01', [
      ['9001', '50000.00', '0.00'],
      ['5101', '0.00', '50000.00'],
    ]);
    let fp = await api.getFinancialPosition({ date: '2026-12-31' });
    expect(fp.balanced).toBe(false);
    expect(fp.difference.current).toBe('-50000.00');
    expect(fp.unmapped.map((u) => u.code)).toEqual(['9001']);
    expect(fp.unmapped[0].current).toBe('50000.00');

    await expectApiError(api.updateAccountMapping(acc.id, { lineCode: 'IS_REVENUE' }), 400);
    const mapped = await api.updateAccountMapping(acc.id, { lineCode: 'BS_OTHER_CURRENT_ASSETS' });
    expect(mapped).toMatchObject({ ownLineCode: 'BS_OTHER_CURRENT_ASSETS', origin: 'own', statement: 'financial_position' });
    fp = await api.getFinancialPosition({ date: '2026-12-31' });
    expect(fp.balanced).toBe(true);
    expect(fp.unmapped).toEqual([]);

    const report = await api.getAccountMapping();
    const child = report.accounts.find((a) => a.code === '1101')!;
    expect(child).toMatchObject({ lineCode: 'BS_CASH', origin: 'standard', ownLineCode: null });
  });

  it('opening balances: rejects unbalanced, posts one active entry, replaces via reversal, cancels with []', async () => {
    await freshCompany();
    const initial = await api.getOpeningBalances();
    expect(initial).toMatchObject({ entry: null, defaultDate: '2026-01-01', editable: true, lines: [] });

    await expectApiError(
      api.saveOpeningBalances({
        lines: [
          { accountId: byCode('1101'), debit: '500000.00', credit: '0.00' },
          { accountId: byCode('5101'), debit: '0.00', credit: '400000.00' },
        ],
      }),
      400,
    );
    await expectApiError(
      api.saveOpeningBalances({
        lines: [
          { accountId: byCode('110'), debit: '1.00', credit: '0.00' },
          { accountId: byCode('5101'), debit: '0.00', credit: '1.00' },
        ],
      }),
      400,
    );

    const first = await api.saveOpeningBalances({
      lines: [
        { accountId: byCode('1101'), debit: '500000.00', credit: '0.00' },
        { accountId: byCode('5101'), debit: '0.00', credit: '500000.00' },
        { accountId: byCode('1102'), debit: '0.00', credit: '0.00' },
      ],
    });
    expect(first.entry?.date).toBe('2026-01-01');
    expect(first.lines).toHaveLength(2); // тэг мөр хаягдана
    expect(first.totalDebit).toBe('500000.00');

    // Огнооны өмнөх өдрийн эцсийн үлдэгдэл: СБТ-ийн харьцуулах багана, ГБ-ийн эхний үлдэгдэл
    let fp = await api.getFinancialPosition({ date: '2026-06-30' });
    expect(cash(fp).comparative).toBe('500000.00');
    expect(cash(fp).current).toBe('500000.00');
    const tb = await api.getTrialBalance({ from: '2026-01-01', to: '2026-12-31' });
    expect(tb.rows.find((r) => r.code === '1101')!.openingDebit).toBe('500000.00');

    // Журналаас өөрчлөхийг хориглоно
    await expectApiError(api.reverseJournalEntry(first.entry!.id, { date: '2026-01-01' }), 409);
    await expectApiError(api.deleteJournalEntry(first.entry!.id), 409);

    const second = await api.saveOpeningBalances({
      lines: [
        { accountId: byCode('1101'), debit: '700000.00', credit: '0.00' },
        { accountId: byCode('5101'), debit: '0.00', credit: '700000.00' },
      ],
    });
    expect(second.entry!.id).not.toBe(first.entry!.id);
    expect(second.entry!.date).toBe('2026-01-01');
    const old = await api.getJournalEntry(first.entry!.id);
    expect(old.status).toBe('reversed');
    const reversal = await api.getJournalEntry(old.reversedById!);
    expect(reversal).toMatchObject({ source: 'opening', date: '2026-01-01', reversalOfId: first.entry!.id });
    fp = await api.getFinancialPosition({ date: '2026-06-30' });
    expect(cash(fp).comparative).toBe('700000.00');

    // Огнооноос өмнө батлагдсан бичилт байвал шинэ (хожуу) огноогоор оруулах боломжгүй
    await post('2026-02-01', [
      ['7103', '1000.00', '0.00'],
      ['1101', '0.00', '1000.00'],
    ]);
    await expectApiError(
      api.saveOpeningBalances({
        date: '2026-03-01',
        lines: [
          { accountId: byCode('1101'), debit: '1.00', credit: '0.00' },
          { accountId: byCode('5101'), debit: '0.00', credit: '1.00' },
        ],
      }),
      409,
    );

    const cleared = await api.saveOpeningBalances({ lines: [] });
    expect(cleared.entry).toBeNull();
    fp = await api.getFinancialPosition({ date: '2026-06-30' });
    expect(cash(fp).comparative).toBe('0.00');
    const opening = (await api.listJournalEntries({ pageSize: 200 })).items.filter((e) => e.source === 'opening');
    // 2 эхний үлдэгдэл (хоёулаа reversed) + 2 сторно
    expect(opening.filter((e) => e.status === 'reversed')).toHaveLength(2);
    expect(opening).toHaveLength(4);
  });
});

describe('statements date helpers', () => {
  it('comparative range: whole months → previous months, otherwise previous days', () => {
    expect(comparativeRange('2026-01-01', '2026-03-31')).toEqual({ from: '2025-10-01', to: '2025-12-31' });
    expect(comparativeRange('2026-03-01', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(comparativeRange('2026-01-10', '2026-01-19')).toEqual({ from: '2025-12-31', to: '2026-01-09' });
  });

  it('previous fiscal year end respects fiscalYearStartMonth', () => {
    expect(previousFiscalYearEnd('2026-11-29', 1)).toBe('2025-12-31');
    expect(previousFiscalYearEnd('2026-11-29', 7)).toBe('2026-06-30');
    expect(previousFiscalYearEnd('2026-03-01', 7)).toBe('2025-06-30');
  });
});
