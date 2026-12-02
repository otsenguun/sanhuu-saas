import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { accountIds, type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createFixedAssetsTestApp, destroyFixedAssetsTestApp } from './fixed-assets-test-app';

jest.setTimeout(90_000);

interface RunDto {
  id: string;
  year: number;
  month: number;
  status: string;
  totalAmount: string;
  totalTaxAmount: string;
  assetCount: number;
  journalEntryId: string | null;
  reversalEntryId: string | null;
}
interface EntryDto {
  status: string;
  source: string;
  date: string;
  lines: { accountCode: string; debit: string; credit: string }[];
}

describe('Fixed assets: depreciation runs (e2e)', () => {
  let ctx: LedgerTestContext;
  let co: string;
  let A: Client;
  let acc: (code: string) => string;
  let catId: string;

  const insertCategory = (company: string, code: string, exp: string, accum: string, asset: string) =>
    ctx.db.withTenant(company, async (tx) => {
      const id = randomUUID();
      await tx.execute(
        sql`insert into fixed_assets.categories (id, company_id, code, name, asset_account_id, accumulated_account_id, expense_account_id, default_useful_life_months, tax_useful_life_months)
            values (${id}, ${company}, ${code}, ${'Ангилал ' + code}, ${asset}, ${accum}, ${exp}, 12, 24)`,
      );
      return id;
    });

  const insertAsset = (
    company: string,
    category: string,
    code: string,
    o: {
      inService: string;
      cost: string;
      life: number;
      taxLife?: number;
      salvage?: string;
      method?: string;
      opening?: string;
      openingTax?: string;
      openingPeriod?: string;
      status?: string;
    },
  ) =>
    ctx.db.withTenant(company, async (tx) => {
      const id = randomUUID();
      await tx.execute(
        sql`insert into fixed_assets.assets (id, company_id, code, name, category_id, status, acquisition_date, in_service_date, cost, salvage_value, method,
              useful_life_months, tax_useful_life_months, opening_accumulated_depreciation, opening_tax_accumulated_depreciation, opening_period, activated_at, created_by)
            values (${id}, ${company}, ${code}, ${'Хөрөнгө ' + code}, ${category}, ${o.status ?? 'active'}, ${o.inService}, ${o.inService}, ${o.cost}, ${o.salvage ?? '0'},
              ${o.method ?? 'straight_line'}, ${o.life}, ${o.taxLife ?? o.life}, ${o.opening ?? '0'}, ${o.openingTax ?? '0'}, ${o.openingPeriod ?? null}, now(), ${ctx.userId})`,
      );
      return id;
    });

  const setDisposed = (company: string, id: string, date: string) =>
    ctx.db.withTenant(company, async (tx) => {
      await tx.execute(
        sql`update fixed_assets.assets set status = 'disposed', disposal_date = ${date} where company_id = ${company} and id = ${id}`,
      );
    });

  const run = async (api: Client, year: number, month: number, status = 201) =>
    (await api.post('/fixed-assets/depreciation-runs', { year, month }).expect(status)).body as RunDto;
  const entry = async (api: Client, id: string) => (await api.get(`/ledger/journal-entries/${id}`).expect(200)).body as EntryDto;

  let co2: string;
  let co3: string;
  let B: Client;
  let C: Client;
  let cat2: string;
  let cat3: string;
  let a1: string;

  beforeAll(async () => {
    ctx = await createFixedAssetsTestApp();
    co = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    co2 = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    co3 = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    A = client(ctx, co);
    B = client(ctx, co2);
    C = client(ctx, co3);
    acc = await accountIds(A);
    const acc2 = await accountIds(B);
    const acc3 = await accountIds(C);
    catId = await insertCategory(co, 'T1', acc('7304'), acc('2205'), acc('2105'));
    cat2 = await insertCategory(co2, 'T1', acc2('7304'), acc2('2205'), acc2('2105'));
    cat3 = await insertCategory(co3, 'T1', acc3('7304'), acc3('2205'), acc3('2105'));
  });
  afterAll(async () => destroyFixedAssetsTestApp(ctx));

  it('catch-up first run, journal, sequence and duplicate rules', async () => {
    // A1: 1200/12 = 100/сар, эхлэх сар 2026-02, татвар 24 сар = 50/сар. B1: 600/12 = 50/сар, эхлэх сар 2026-01
    a1 = await insertAsset(co, catId, 'A1', { inService: '2026-01-10', cost: '1200.00', life: 12, taxLife: 24 });
    await insertAsset(co, catId, 'B1', { inService: '2025-12-20', cost: '600.00', life: 12 });
    // ноорог хөрөнгө орохгүй
    await ctx.db.withTenant(co, (tx) =>
      tx.execute(
        sql`insert into fixed_assets.assets (company_id, code, name, category_id, status, acquisition_date, in_service_date, cost, method, useful_life_months, tax_useful_life_months, created_by)
            values (${co}, 'DR1', 'Ноорог', ${catId}, 'draft', '2025-01-01', '2025-01-01', 999, 'straight_line', 12, 12, ${ctx.userId})`,
      ),
    );

    const pv = (await A.post('/fixed-assets/depreciation-runs/preview', { year: 2026, month: 3 }).expect(200)).body;
    expect(pv.blockedReason).toBeNull();
    expect(pv.totalAmount).toBe('350.00'); // A1: 2 сар 200 + B1: 3 сар 150
    expect(pv.totalTaxAmount).toBe('250.00'); // A1 100 + B1 150
    expect(pv.lines).toHaveLength(2);
    expect((await A.get('/fixed-assets/depreciation-runs').expect(200)).body).toHaveLength(0);

    const r3 = await run(A, 2026, 3);
    expect(r3).toMatchObject({ status: 'posted', totalAmount: '350.00', totalTaxAmount: '250.00', assetCount: 2 });
    const e = await entry(A, r3.journalEntryId!);
    expect(e).toMatchObject({ status: 'posted', source: 'fixed_assets', date: '2026-03-31' });
    expect(e.lines.map((l) => `${l.accountCode}:${l.debit}:${l.credit}`).sort()).toEqual(['2205:0.00:350.00', '7304:350.00:0.00']);

    await run(A, 2026, 3, 409); // давтан
    await run(A, 2026, 5, 409); // сар алгасах
    await run(A, 2026, 2, 409); // өмнөх сар
    const pvBad = (await A.post('/fixed-assets/depreciation-runs/preview', { year: 2026, month: 5 }).expect(200)).body;
    expect(pvBad.blockedReason).toEqual(expect.any(String));
    expect(pvBad.lines).toHaveLength(0);

    const r4 = await run(A, 2026, 4);
    expect(r4.totalAmount).toBe('150.00');
    expect(r4.totalTaxAmount).toBe('100.00');

    const detail = (await A.get(`/fixed-assets/depreciation-runs/${r3.id}`).expect(200)).body;
    expect(
      detail.lines.map(
        (l: { assetCode: string; amount: string; accumulatedAfter: string; netBookValueAfter: string }) =>
          `${l.assetCode}:${l.amount}:${l.accumulatedAfter}:${l.netBookValueAfter}`,
      ),
    ).toEqual(['A1:200.00:200.00:1000.00', 'B1:150.00:150.00:450.00']);
    expect(((await A.get('/fixed-assets/depreciation-runs').expect(200)).body as RunDto[]).map((r) => r.month)).toEqual([4, 3]);
  });

  it('schedule and depreciation report', async () => {
    const s = (await A.get(`/fixed-assets/assets/${a1}/schedule`).expect(200)).body;
    expect(s.startPeriod).toBe('2026-02');
    expect(s.rows).toHaveLength(24); // татварын 24 сар
    expect(s.rows[0]).toMatchObject({ period: '2026-02', amount: '100.00', accumulated: '100.00', netBookValue: '1100.00', taxAmount: '50.00', posted: true });
    expect(s.rows[2].posted).toBe(true); // 2026-04
    expect(s.rows[3].posted).toBe(false); // 2026-05
    expect(s.rows[11]).toMatchObject({ period: '2027-01', accumulated: '1200.00', netBookValue: '0.00' });
    expect(s.rows[12].amount).toBe('0.00');
    expect(s.rows[23].taxAccumulated).toBe('1200.00');
    await A.get(`/fixed-assets/assets/${randomUUID()}/schedule`).expect(404);

    const rep = (await A.get('/fixed-assets/reports/depreciation?from=2026-03&to=2026-04').expect(200)).body;
    expect(
      rep.rows.map((r: { code: string; amount: string; taxAmount: string; difference: string }) => `${r.code}:${r.amount}:${r.taxAmount}:${r.difference}`),
    ).toEqual(['A1:300.00:150.00:150.00', 'B1:200.00:200.00:0.00']);
    expect(rep.totals).toEqual({ amount: '500.00', taxAmount: '350.00', difference: '150.00' });
    const rep4 = (await A.get('/fixed-assets/reports/depreciation?from=2026-04&to=2026-04').expect(200)).body;
    expect(rep4.totals.amount).toBe('150.00');
    await A.get('/fixed-assets/reports/depreciation?from=2026-4&to=2026-04').expect(400);
  });

  it('cancel: only latest, journal reversed, month can be re-run', async () => {
    const runs = (await A.get('/fixed-assets/depreciation-runs').expect(200)).body as RunDto[];
    const [r4, r3] = runs;
    await A.post(`/fixed-assets/depreciation-runs/${r3.id}/cancel`).expect(409);
    const c = (await A.post(`/fixed-assets/depreciation-runs/${r4.id}/cancel`).expect(200)).body as RunDto;
    expect(c.status).toBe('cancelled');
    const rev = await entry(A, c.reversalEntryId!);
    expect(rev.date).toBe('2026-04-30');
    expect(rev.lines.map((l) => `${l.accountCode}:${l.debit}:${l.credit}`).sort()).toEqual(['2205:150.00:0.00', '7304:0.00:150.00']);
    await A.post(`/fixed-assets/depreciation-runs/${r4.id}/cancel`).expect(409); // дахин цуцлах
    // цуцлагдсан run тайланд орохгүй
    expect((await A.get('/fixed-assets/reports/depreciation?from=2026-04&to=2026-04').expect(200)).body.totals.amount).toBe('0.00');
    const again = await run(A, 2026, 4);
    expect(again.totalAmount).toBe('150.00');
    const s = (await A.get(`/fixed-assets/assets/${a1}/schedule`).expect(200)).body;
    expect(s.rows[2].posted).toBe(true);
  });

  it('closed period → 409; reopen works', async () => {
    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    const may = periods.find((p) => p.month === 5)!;
    await A.post(`/ledger/periods/${may.id}/close`).expect(200);
    const pv = (await A.post('/fixed-assets/depreciation-runs/preview', { year: 2026, month: 5 }).expect(200)).body;
    expect(pv.blockedReason).toContain('хаагдсан');
    await run(A, 2026, 5, 409);
    await A.post(`/ledger/periods/${may.id}/reopen`).expect(200);
    expect((await run(A, 2026, 5)).totalAmount).toBe('150.00');
  });

  it('opening accumulated, disposed-later asset, cancel blocked by disposal', async () => {
    // C1: эхлэх сар 2025-07, opening 700 (2026-02 эцэст); S(2026-03) n=9 = 900 → 200
    await insertAsset(co2, cat2, 'C1', { inService: '2025-06-30', cost: '1200.00', life: 12, opening: '700.00', openingPeriod: '2026-02' });
    // D1: 2026-04-10-д хасагдсан → 3-р сард элэгдэнэ (эхлэх сар 02: n=2 → 200)
    const d1 = await insertAsset(co2, cat2, 'D1', { inService: '2026-01-10', cost: '1200.00', life: 12 });
    await setDisposed(co2, d1, '2026-04-10');
    // E1: 3-р сард хассан → элэгдэхгүй
    const e1 = await insertAsset(co2, cat2, 'E1', { inService: '2026-01-10', cost: '1200.00', life: 12 });
    await setDisposed(co2, e1, '2026-03-15');

    const r = await run(B, 2026, 3);
    expect(r.totalAmount).toBe('400.00');
    expect(r.assetCount).toBe(2);
    const detail = (await B.get(`/fixed-assets/depreciation-runs/${r.id}`).expect(200)).body;
    expect(detail.lines.find((l: { assetCode: string }) => l.assetCode === 'C1')).toMatchObject({
      amount: '200.00',
      accumulatedAfter: '900.00',
      netBookValueAfter: '300.00',
    });
    await B.post(`/fixed-assets/depreciation-runs/${r.id}/cancel`).expect(409);
  });

  it('zero total run: no journal; roles', async () => {
    await insertAsset(co3, cat3, 'Z1', { inService: '2026-03-10', cost: '500.00', life: 10 });
    const r = await run(C, 2026, 2);
    expect(r).toMatchObject({ totalAmount: '0.00', assetCount: 0, journalEntryId: null });
    const cancelled = (await C.post(`/fixed-assets/depreciation-runs/${r.id}/cancel`).expect(200)).body as RunDto;
    expect(cancelled).toMatchObject({ status: 'cancelled', reversalEntryId: null });

    const viewer = client(ctx, co3, 'viewer');
    await viewer.get('/fixed-assets/depreciation-runs').expect(200);
    await viewer.post('/fixed-assets/depreciation-runs/preview', { year: 2026, month: 4 }).expect(200);
    await viewer.post('/fixed-assets/depreciation-runs', { year: 2026, month: 4 }).expect(403);
    await viewer.post(`/fixed-assets/depreciation-runs/${r.id}/cancel`).expect(403);
    const acct = client(ctx, co3, 'accountant');
    expect((await acct.post('/fixed-assets/depreciation-runs', { year: 2026, month: 4 }).expect(201)).body.totalAmount).toBe('50.00');
    await C.post('/fixed-assets/depreciation-runs', { year: 2026, month: 13 }).expect(400);
  });
});
