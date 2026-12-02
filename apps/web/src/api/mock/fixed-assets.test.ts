import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, AssetInput } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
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

describe('mock fixed assets API', () => {
  let api: ApiClient;
  let accounts: Account[];
  const acc = (code: string) => accounts.find((a) => a.code === code)!.id;
  const asset = async (code: string) => (await api.listAssets({ search: code })).items.find((a) => a.code === code)!;

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
    accounts = await api.listAccounts();
  });

  const newAsset = async (p: Partial<AssetInput> = {}) => {
    const cat = (await api.listAssetCategories()).find((c) => c.code === '2104')!;
    return api.createAsset({
      code: 'ТЕСТ-1',
      name: 'Тест',
      categoryId: cat.id,
      acquisitionDate: '2026-11-15',
      inServiceDate: '2026-11-15',
      cost: '1200.00',
      salvageValue: '0.00',
      method: 'straight_line',
      decliningFactor: '2',
      usefulLifeMonths: 12,
      taxUsefulLifeMonths: 24,
      openingAccumulatedDepreciation: '0.00',
      openingTaxAccumulatedDepreciation: '0.00',
      openingPeriod: null,
      location: null,
      responsiblePerson: null,
      description: null,
      ...p,
    });
  };

  it('seeds categories, assets and three posted runs', async () => {
    const cats = await api.listAssetCategories();
    expect(cats.map((c) => c.code)).toEqual(['2101', '2102', '2103', '2104']);
    const runs = await api.listDepreciationRuns();
    expect(runs.map((r) => `${r.year}-${r.month}`)).toEqual(['2026-11', '2026-10', '2026-9']);
    expect(runs[0].totalAmount).toBe('580000.00');
    const laptop = await api.getAsset((await asset('ҮХ-0001')).id);
    expect(laptop.accumulatedDepreciation).toBe('200000.00');
    expect(laptop.netBookValue).toBe('5800000.00');
    expect(laptop.acquisitionEntryId).toBeTruthy();
    expect((await asset('ҮХ-0004')).status).toBe('draft');
  });

  it('enforces run sequence and posts a balanced journal; cancel only the latest', async () => {
    await expectApiError(api.createDepreciationRun({ year: 2027, month: 2 }), 409);
    const preview = await api.previewDepreciationRun({ year: 2027, month: 2 });
    expect(preview.blockedReason).toBeTruthy();
    const ok = await api.previewDepreciationRun({ year: 2026, month: 12 });
    expect(ok.blockedReason).toBeNull();
    const run = await api.createDepreciationRun({ year: 2026, month: 12 });
    const entry = await api.getJournalEntry(run.journalEntryId!);
    expect(entry.source).toBe('fixed_assets');
    expect(entry.totalDebit).toBe(run.totalAmount);
    const nov = (await api.listDepreciationRuns()).find((r) => r.month === 11)!;
    await expectApiError(api.cancelDepreciationRun(nov.id), 409);
    const cancelled = await api.cancelDepreciationRun(run.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.reversalEntryId).toBeTruthy();
    // after cancelling, December can be run again
    expect((await api.previewDepreciationRun({ year: 2026, month: 12 })).blockedReason).toBeNull();
  });

  it('activates a draft with a journal, restricts edits, and blocks delete once active', async () => {
    const a = await newAsset();
    await api.updateAsset(a.id, { ...(await toInput(a.id)), cost: '1500.00' });
    const active = await api.activateAsset(a.id, { acquisitionPosting: 'journal', counterAccountId: acc('3101'), partnerId: null });
    expect(active.status).toBe('active');
    expect((await api.getJournalEntry(active.acquisitionEntryId!)).totalDebit).toBe('1500.00');
    await expectApiError(api.updateAsset(a.id, { ...(await toInput(a.id)), cost: '1.00' }), 409);
    expect((await api.updateAsset(a.id, { ...(await toInput(a.id)), name: 'Шинэ нэр' })).name).toBe('Шинэ нэр');
    await expectApiError(api.deleteAsset(a.id), 409);
  });

  async function toInput(id: string): Promise<AssetInput> {
    const a = await api.getAsset(id);
    return {
      code: a.code,
      name: a.name,
      categoryId: a.category.id,
      acquisitionDate: a.acquisitionDate,
      inServiceDate: a.inServiceDate,
      cost: a.cost,
      salvageValue: a.salvageValue,
      method: a.method,
      decliningFactor: a.decliningFactor,
      usefulLifeMonths: a.usefulLifeMonths,
      taxUsefulLifeMonths: a.taxUsefulLifeMonths,
      openingAccumulatedDepreciation: a.openingAccumulatedDepreciation,
      openingTaxAccumulatedDepreciation: a.openingTaxAccumulatedDepreciation,
      openingPeriod: a.openingPeriod,
      location: a.location,
      responsiblePerson: a.responsiblePerson,
      description: a.description,
    };
  }

  it('disposal needs prior depreciation, books gain/loss, and can be cancelled', async () => {
    const id = (await asset('ҮХ-0001')).id;
    // a late-activated asset that should already have depreciated cannot be disposed before the runs catch up
    const late = await newAsset({ code: 'ТЕСТ-2', acquisitionDate: '2026-06-01', inServiceDate: '2026-06-01' });
    await api.activateAsset(late.id, { acquisitionPosting: 'none', counterAccountId: null, partnerId: null });
    await expectApiError(api.disposeAsset(late.id, { date: '2026-12-10', type: 'write_off', proceeds: '0.00', proceedsAccountId: null, partnerId: null, reason: '' }), 409);
    const sold = await api.disposeAsset(id, { date: '2026-12-10', type: 'sale', proceeds: '6000000.00', proceedsAccountId: acc('1102'), partnerId: null, reason: 'Худалдсан' });
    expect(sold.status).toBe('disposed');
    // NBV 5,800,000 (Nov) → gain 200,000
    expect(sold.disposal!.gainLoss).toBe('200000.00');
    const entry = await api.getJournalEntry(sold.disposal!.entryId);
    expect(entry.totalDebit).toBe('6200000.00');
    // disposed in December: cannot cancel November's run
    const nov = (await api.listDepreciationRuns()).find((r) => r.month === 11)!;
    await expectApiError(api.cancelDepreciationRun(nov.id), 409);
    const back = await api.cancelAssetDisposal(id, { date: '2026-12-11' });
    expect(back.status).toBe('active');
    expect(back.disposal).toBeNull();
  });

  it('schedule marks posted months; reports agree with runs', async () => {
    const id = (await asset('ҮХ-0001')).id;
    const sch = await api.getAssetSchedule(id);
    expect(sch.startPeriod).toBe('2026-10');
    expect(sch.rows.slice(0, 3).map((r) => r.posted)).toEqual([true, true, false]);
    expect(sch.rows.at(-1)!.netBookValue).toBe('0.00');
    const reg = await api.getAssetRegister({ date: '2026-12-03' });
    expect(reg.totals.cost).toBe('69600000.00');
    expect(reg.totals.accumulatedDepreciation).toBe('1610000.00');
    const dep = await api.getAssetDepreciationReport({ from: '2026-10', to: '2026-11' });
    expect(dep.totals.amount).toBe('1160000.00');
    expect(dep.totals.difference).toBe(
      (Number(dep.totals.amount) - Number(dep.totals.taxAmount)).toFixed(2),
    );
  });
});
