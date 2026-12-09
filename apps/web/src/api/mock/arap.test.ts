import { beforeEach, describe, expect, it } from 'vitest';
import type { Partner } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { buildOpenItems, buildSummary, planAutoSettle, type ArapLine } from './arap-logic';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

const MISSING = '00000000-0000-4000-8000-000000000000';

const statusOf = async (p: Promise<unknown>): Promise<number | null> => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  return e instanceof ApiRequestError ? e.status : null;
};

describe('arap mock API', () => {
  let api: ApiClient;
  let id: (code: string) => string;
  let a: Partner;
  let b: Partner;
  let e1: string; // Дт 1000 (2026-01-10)
  let e2: string; // Дт 500 (2026-02-10)
  let e3: string; // Кт 700 (2026-03-01)

  const post = async (date: string, lines: { code: string; debit?: string; credit?: string; partnerId?: string }[]) => {
    const e = await api.createJournalEntry({
      date,
      description: 'Тест',
      lines: lines.map((l) => ({ accountId: id(l.code), debit: l.debit ?? '0.00', credit: l.credit ?? '0.00', ...(l.partnerId ? { partnerId: l.partnerId } : {}) })),
    });
    return api.postJournalEntry(e.id);
  };
  const lineOf = (entry: { lines: { id: string; accountId: string }[] }) => entry.lines.find((l) => l.accountId === id('1201'))!.id;
  const items = (extra: Record<string, unknown> = {}) => api.listOpenItems({ side: 'receivable', status: 'all', partnerId: a.id, ...extra });

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    const c = await api.createCompany({ name: 'Тулгалт ХХК', registrationNumber: '7300001', isVatPayer: true, fiscalYearStartMonth: 1, startYear: 2026 });
    companyStore.set(c.id);
    const accounts = await api.listAccounts();
    id = (code) => accounts.find((x) => x.code === code)!.id;
    expect(accounts.find((x) => x.code === '1201')!.partnerLedger).toBe('receivable');
    expect(accounts.find((x) => x.code === '3101')!.partnerLedger).toBe('payable');
    a = await api.createPartner({ type: 'organization', name: 'Анар ХХК', registrationNumber: '7300002', isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] });
    b = await api.createPartner({ type: 'organization', name: 'Бат ХХК', registrationNumber: '7300003', isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] });
    const r1 = await post('2026-01-10', [{ code: '1201', debit: '1000.00', partnerId: a.id }, { code: '6101', credit: '1000.00' }]);
    const r2 = await post('2026-02-10', [{ code: '1201', debit: '500.00', partnerId: a.id }, { code: '6101', credit: '500.00' }]);
    const r3 = await post('2026-03-01', [{ code: '1101', debit: '700.00' }, { code: '1201', credit: '700.00', partnerId: a.id }]);
    [e1, e2, e3] = [lineOf(r1), lineOf(r2), lineOf(r3)];
  });

  it('computes list totals and remaining', async () => {
    const page = await items();
    expect(page.total).toBe(3);
    // ▲ 1000 + 500, ▼ 700 → цэвэр 800
    expect(page.totals).toMatchObject({ increase: '1500.00', increaseRemaining: '1500.00', decrease: '700.00', decreaseRemaining: '700.00', outstanding: '800.00', overdue: '1500.00' });
    expect(page.items.map((i) => [i.direction, i.amount])).toEqual([['debit', '1000.00'], ['debit', '500.00'], ['credit', '700.00']]);
    expect((await items({ direction: 'decrease' })).total).toBe(1);
    expect((await api.listOpenItems({ side: 'payable' })).total).toBe(0);
  });

  it('settles manually, updates remaining and lists candidates', async () => {
    expect((await api.listSettlementCandidates(e3)).map((i) => i.lineId)).toEqual([e1, e2]);
    await api.createSettlement({ debitLineId: e1, creditLineId: e3, amount: '400.00' });
    const page = await items();
    expect(page.items.map((i) => i.remaining)).toEqual(['600.00', '500.00', '300.00']);
    expect(page.totals).toMatchObject({ increaseRemaining: '1100.00', decreaseRemaining: '300.00', outstanding: '800.00' });
    const detail = await api.getOpenItem(e3);
    expect(detail.settlements).toHaveLength(1);
    expect(detail.settlements[0]).toMatchObject({ amount: '400.00', kind: 'manual' });
    expect(detail.settlements[0]!.counterpart.lineId).toBe(e1);
    expect((await items({ status: 'settled' })).total).toBe(0);
  });

  it('rejects invalid settlements', async () => {
    expect(await statusOf(api.createSettlement({ debitLineId: e1, creditLineId: e3, amount: '800.00' }))).toBe(400);
    expect(await statusOf(api.createSettlement({ debitLineId: e1, creditLineId: e2, amount: '10.00' }))).toBe(400);
    expect(await statusOf(api.createSettlement({ debitLineId: e3, creditLineId: e1, amount: '10.00' }))).toBe(400);
    expect(await statusOf(api.createSettlement({ debitLineId: e1, creditLineId: e3, amount: '0.00' }))).toBe(400);
    expect(await statusOf(api.createSettlement({ debitLineId: e1, creditLineId: MISSING, amount: '1.00' }))).toBe(404);
    const other = await post('2026-03-05', [{ code: '1101', debit: '50.00' }, { code: '1201', credit: '50.00', partnerId: b.id }]);
    expect(await statusOf(api.createSettlement({ debitLineId: e1, creditLineId: lineOf(other), amount: '10.00' }))).toBe(400);
    expect(await statusOf(api.deleteSettlement(MISSING))).toBe(404);
  });

  it('auto-settles FIFO and cancelling re-opens lines', async () => {
    expect(await api.autoSettle({ partnerId: a.id, side: 'receivable' })).toEqual({ created: 1, amount: '700.00' });
    const page = await items();
    expect(page.items.map((i) => [i.remaining, i.status])).toEqual([['300.00', 'open'], ['500.00', 'open'], ['0.00', 'settled']]);
    expect((await items({ status: 'open' })).total).toBe(2);
    expect(await api.autoSettle({ partnerId: a.id, side: 'receivable' })).toEqual({ created: 0, amount: '0.00' });
    const s = (await api.getOpenItem(e3)).settlements[0]!;
    expect(s.kind).toBe('auto');
    await api.deleteSettlement(s.id);
    expect((await items()).totals).toMatchObject({ increaseRemaining: '1500.00', decreaseRemaining: '700.00', outstanding: '800.00' });
  });

  it('reversal closes the original and cannot be deleted; summary counts unassigned lines', async () => {
    await api.autoSettle({ partnerId: a.id, side: 'receivable' });
    const entries = await api.listJournalEntries({ pageSize: 50 });
    const first = entries.items.find((e) => e.date === '2026-01-10')!;
    await api.reverseJournalEntry(first.id, { date: '2026-01-20' });
    const detail = await api.getOpenItem(e1);
    expect(detail.status).toBe('settled');
    expect(detail.settlements.map((x) => x.kind)).toEqual(['reversal']);
    expect((await api.getOpenItem(e3)).status).toBe('open');
    expect(await statusOf(api.deleteSettlement(detail.settlements[0]!.id))).toBe(409);

    await post('2026-04-01', [{ code: '1101', debit: '5.00' }, { code: '1201', credit: '5.00' }]);
    const sum = await api.getArapSummary('2026-12-31');
    expect(sum.unassignedLines).toBe(1);
    expect(sum.receivable.outstanding).toBe('-200.00');
  });

  it('validates partnerLedger flag changes', async () => {
    await api.createSettlement({ debitLineId: e1, creditLineId: e3, amount: '1.00' });
    expect(await statusOf(api.updateAccount(id('1201'), { partnerLedger: null }))).toBe(409);
    expect(await statusOf(api.updateAccount(id('120'), { partnerLedger: 'receivable' }))).toBe(400);
    expect((await api.updateAccount(id('1101'), { partnerLedger: 'receivable' })).partnerLedger).toBe('receivable');
  });
});

describe('arap-logic', () => {
  const L = (lineId: string, date: string, debit: string, credit: string): ArapLine => ({
    lineId,
    entryId: lineId,
    entryNumber: lineId,
    source: 'manual',
    document: null,
    date,
    dueDate: date,
    partnerId: 'p',
    partnerName: 'P',
    accountId: 'acc',
    accountCode: '3101',
    side: 'payable',
    debit,
    credit,
    description: null,
  });
  it('payable side: credit increases; summary buckets and FIFO plan', () => {
    const items = buildOpenItems([L('x', '2026-01-01', '0.00', '300.00'), L('y', '2026-05-01', '0.00', '200.00'), L('z', '2026-05-02', '50.00', '0.00')], [], '2026-06-01');
    const s = buildSummary(items, '2026-06-01', 2).payable;
    expect(s).toMatchObject({ outstanding: '450.00', overdue: '500.00', unappliedCredits: '50.00', openItemCount: 3, partnerCount: 1 });
    expect(s.aging).toMatchObject({ over90: '300.00', d31_60: '200.00', current: '0.00' });
    expect(s.topPartners[0]).toMatchObject({ partnerId: 'p', outstanding: '450.00' });
    expect(planAutoSettle(items)).toEqual([{ debitLineId: 'z', creditLineId: 'x', partnerId: 'p', accountId: 'acc', amount: '50.00' }]);
  });
});
