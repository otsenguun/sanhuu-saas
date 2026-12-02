import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { accountIds, type Client, client, createCompany, createPartner, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createFixedAssetsTestApp, destroyFixedAssetsTestApp } from './fixed-assets-test-app';

describe('Fixed assets: settings, categories, assets, activation, disposal, register', () => {
  let ctx: LedgerTestContext;
  let companyId: string;
  let api: Client;
  let acc: (code: string) => string;
  let cat: { id: string; code: string };
  let seq = 0;

  beforeAll(async () => {
    ctx = await createFixedAssetsTestApp();
    companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    api = client(ctx, companyId);
    acc = await accountIds(api);
    const cats = (await api.get('/fixed-assets/categories').expect(200)).body as { id: string; code: string }[];
    cat = cats.find((c) => c.code === '2105')!;
  });
  afterAll(() => destroyFixedAssetsTestApp(ctx));

  const body = (over: Record<string, unknown> = {}) => ({
    code: `FA-${++seq}`,
    name: 'Зөөврийн компьютер',
    categoryId: cat.id,
    acquisitionDate: '2026-01-10',
    inServiceDate: '2026-01-10',
    cost: '1200.00',
    salvageValue: '0.00',
    method: 'straight_line',
    usefulLifeMonths: 12,
    taxUsefulLifeMonths: 24,
    ...over,
  });
  const create = async (over: Record<string, unknown> = {}) => (await api.post('/fixed-assets/assets', body(over)).expect(201)).body;
  const activate = async (id: string) => (await api.post(`/fixed-assets/assets/${id}/activate`, { acquisitionPosting: 'none' }).expect(201)).body;

  /** posted run + line-ийг SQL-ээр шууд оруулна */
  async function insertRun(year: number, month: number, lines: { assetId: string; amount: string; tax: string }[]) {
    const runId = randomUUID();
    await ctx.db.withTenant(companyId, async (tx) => {
      await tx.execute(
        sql`insert into fixed_assets.depreciation_runs (id, company_id, year, month, status, total_amount, total_tax_amount, posted_by) values (${runId}, ${companyId}, ${year}, ${month}, 'posted', '0', '0', ${ctx.userId})`,
      );
      for (const l of lines) {
        await tx.execute(
          sql`insert into fixed_assets.depreciation_lines (company_id, run_id, asset_id, amount, tax_amount, accumulated_after, tax_accumulated_after) values (${companyId}, ${runId}, ${l.assetId}, ${l.amount}, ${l.tax}, '0', '0')`,
        );
      }
    });
    return runId;
  }
  async function deleteRun(runId: string) {
    await ctx.db.withTenant(companyId, async (tx) => {
      await tx.execute(sql`delete from fixed_assets.depreciation_lines where run_id = ${runId}`);
      await tx.execute(sql`delete from fixed_assets.depreciation_runs where id = ${runId}`);
    });
  }
  async function entryLines(entryId: string) {
    const r = await ctx.db.withTenant(companyId, (tx) =>
      tx.execute(
        sql`select a.code, l.debit::text as debit, l.credit::text as credit, l.partner_id from ledger.journal_lines l join ledger.accounts a on a.id = l.account_id where l.entry_id = ${entryId} order by l.line_no`,
      ),
    );
    return r.rows as { code: string; debit: string; credit: string; partner_id: string | null }[];
  }

  it('settings default + standard categories', async () => {
    const s = (await api.get('/fixed-assets/settings').expect(200)).body;
    expect(s.gainAccount.code).toBe('6302');
    expect(s.lossAccount.code).toBe('8302');
    const cats = (await api.get('/fixed-assets/categories').expect(200)).body as { code: string; defaultUsefulLifeMonths: number; taxUsefulLifeMonths: number; isIntangible: boolean; expenseAccount: { code: string }; accumulatedAccount: { code: string } }[];
    expect(cats.map((c) => c.code)).toEqual(['2101', '2102', '2103', '2104', '2105', '2106', '2301']);
    const pc = cats.find((c) => c.code === '2105')!;
    expect([pc.defaultUsefulLifeMonths, pc.taxUsefulLifeMonths, pc.accumulatedAccount.code, pc.expenseAccount.code]).toEqual([36, 24, '2205', '7304']);
    expect(cats.find((c) => c.code === '2301')!.isIntangible).toBe(true);
    // settings update + roles
    await api.put('/fixed-assets/settings', { gainAccountId: acc('6302'), lossAccountId: acc('8302') }).expect(200);
    await client(ctx, companyId, 'accountant').put('/fixed-assets/settings', { gainAccountId: acc('6302'), lossAccountId: acc('8302') }).expect(403);
    await api.put('/fixed-assets/settings', { gainAccountId: acc('8302'), lossAccountId: acc('8302') }).expect(400);
  });

  it('category validation, unique, account change with active assets', async () => {
    const input = (over: Record<string, unknown> = {}) => ({
      code: 'X1',
      name: 'Тест',
      assetAccountId: acc('2106'),
      accumulatedAccountId: acc('2206'),
      expenseAccountId: acc('7304'),
      defaultUsefulLifeMonths: 60,
      taxUsefulLifeMonths: 60,
      ...over,
    });
    await api.post('/fixed-assets/categories', input({ expenseAccountId: acc('2206') })).expect(400);
    const c = (await api.post('/fixed-assets/categories', input()).expect(201)).body;
    await api.post('/fixed-assets/categories', input()).expect(409);
    await client(ctx, companyId, 'accountant').post('/fixed-assets/categories', input({ code: 'X2' })).expect(403);
    const a = await create({ categoryId: c.id });
    await activate(a.id);
    await api.put(`/fixed-assets/categories/${c.id}`, input({ assetAccountId: acc('2104') })).expect(409);
    await api.put(`/fixed-assets/categories/${c.id}`, input({ name: 'Шинэ нэр' })).expect(200);
    const list = (await api.get('/fixed-assets/categories').expect(200)).body as { code: string; activeAssetCount: number }[];
    expect(list.find((x) => x.code === 'X1')!.activeAssetCount).toBe(1);
    await api.put(`/fixed-assets/categories/${c.id}`, input({ isActive: false })).expect(200);
    await api.post('/fixed-assets/assets', body({ categoryId: c.id })).expect(400);
  });

  it('asset CRUD, update rules, 409s, roles, list filters', async () => {
    const a = await create({ name: 'Принтер_100%' });
    expect(a.status).toBe('draft');
    expect(a.netBookValue).toBe('1200.00');
    await api.post('/fixed-assets/assets', body({ code: a.code })).expect(409);
    await client(ctx, companyId, 'viewer').post('/fixed-assets/assets', body()).expect(403);
    await client(ctx, companyId, 'viewer').get(`/fixed-assets/assets/${a.id}`).expect(200);
    await api.post('/fixed-assets/assets', body({ inServiceDate: '2025-01-01' })).expect(400);

    // draft: бүгдийг засна
    const u = (await api.put(`/fixed-assets/assets/${a.id}`, body({ code: a.code, cost: '1500.00', name: 'Принтер_100%' })).expect(200)).body;
    expect(u.cost).toBe('1500.00');

    // list search (escaped %)
    const l1 = (await api.get('/fixed-assets/assets?search=' + encodeURIComponent('_100%')).expect(200)).body;
    expect(l1.items.map((x: { id: string }) => x.id)).toEqual([a.id]);
    const l2 = (await api.get('/fixed-assets/assets?search=' + encodeURIComponent('%')).expect(200)).body;
    expect(l2.items.length).toBe(1);
    expect((await api.get('/fixed-assets/assets?status=active').expect(200)).body.items.every((x: { status: string }) => x.status === 'active')).toBe(true);

    await activate(a.id);
    // active: зөвхөн name/location/...
    const same = { ...body({ code: a.code, cost: '1500.00' }), name: 'Шинэ нэр', location: 'Өрөө 1' };
    const ok = (await api.put(`/fixed-assets/assets/${a.id}`, same).expect(200)).body;
    expect([ok.name, ok.location]).toEqual(['Шинэ нэр', 'Өрөө 1']);
    await api.put(`/fixed-assets/assets/${a.id}`, { ...same, cost: '1600.00' }).expect(409);
    await api.put(`/fixed-assets/assets/${a.id}`, { ...same, usefulLifeMonths: 24 }).expect(409);
    await api.del(`/fixed-assets/assets/${a.id}`).expect(409);
    await api.post(`/fixed-assets/assets/${a.id}/activate`, { acquisitionPosting: 'none' }).expect(409);

    const dr = await create();
    await api.del(`/fixed-assets/assets/${dr.id}`).expect(204);
    await api.get(`/fixed-assets/assets/${dr.id}`).expect(404);
  });

  it('activation journal (Дт 2105 / Кт 3101 + partner) and none', async () => {
    const partnerId = await createPartner(ctx, companyId, { name: 'Нийлүүлэгч' });
    const a = await create({ cost: '2000.00', acquisitionDate: '2026-02-05', inServiceDate: '2026-02-05' });
    await api.post(`/fixed-assets/assets/${a.id}/activate`, { acquisitionPosting: 'journal' }).expect(400);
    const act = (await api.post(`/fixed-assets/assets/${a.id}/activate`, { acquisitionPosting: 'journal', counterAccountId: acc('3101'), partnerId }).expect(201)).body;
    expect(act.status).toBe('active');
    expect(act.acquisitionEntryId).toBeTruthy();
    expect(await entryLines(act.acquisitionEntryId)).toEqual([
      { code: '2105', debit: '2000.00', credit: '0.00', partner_id: null },
      { code: '3101', debit: '0.00', credit: '2000.00', partner_id: partnerId },
    ]);
    const n = await activate((await create()).id);
    expect(n.acquisitionEntryId).toBeNull();
  });

  it('disposal: sale with gain, depreciation-through-previous-month rule, cancel', async () => {
    const a = await create({ cost: '1200.00', acquisitionDate: '2026-01-10', inServiceDate: '2026-01-10', openingAccumulatedDepreciation: '100.00', openingTaxAccumulatedDepreciation: '50.00', openingPeriod: '2026-01' });
    await activate(a.id);
    const sale = { date: '2026-04-15', type: 'sale', proceeds: '900.00', proceedsAccountId: acc('1201'), reason: 'Зарсан' };
    // Эхлэх сар = 2026-02; 2026-03 хүртэл бодогдоогүй -> 409
    await api.post(`/fixed-assets/assets/${a.id}/dispose`, sale).expect(409);
    const r2 = await insertRun(2026, 2, [{ assetId: a.id, amount: '100.00', tax: '50.00' }]);
    await api.post(`/fixed-assets/assets/${a.id}/dispose`, sale).expect(409);
    const r3 = await insertRun(2026, 3, [{ assetId: a.id, amount: '100.00', tax: '50.00' }]);
    // 2026-04 сард run байвал 409
    const r4 = await insertRun(2026, 4, []);
    await api.post(`/fixed-assets/assets/${a.id}/dispose`, sale).expect(409);
    await deleteRun(r4);

    await client(ctx, companyId, 'viewer').post(`/fixed-assets/assets/${a.id}/dispose`, sale).expect(403);
    await api.post(`/fixed-assets/assets/${a.id}/dispose`, { ...sale, proceedsAccountId: null }).expect(400);
    const d = (await api.post(`/fixed-assets/assets/${a.id}/dispose`, sale).expect(201)).body;
    // accumulated = 100 + 100 + 100 = 300 ; NBV 900 ; proceeds 900 -> gain 0 ... use gain check below
    expect(d.status).toBe('disposed');
    expect(d.disposal.gainLoss).toBe('0.00');
    expect(await entryLines(d.disposal.entryId)).toEqual([
      { code: '2205', debit: '300.00', credit: '0.00', partner_id: null },
      { code: '1201', debit: '900.00', credit: '0.00', partner_id: null },
      { code: '2105', debit: '0.00', credit: '1200.00', partner_id: null },
    ]);
    await api.put(`/fixed-assets/assets/${a.id}`, body({ code: a.code })).expect(409);

    // cancel: сараас хойш run байвал 409
    const r5 = await insertRun(2026, 5, []);
    await api.post(`/fixed-assets/assets/${a.id}/cancel-disposal`, { date: '2026-04-20' }).expect(409);
    await deleteRun(r5);
    const c = (await api.post(`/fixed-assets/assets/${a.id}/cancel-disposal`, { date: '2026-04-20' }).expect(201)).body;
    expect(c.status).toBe('active');
    expect(c.disposal).toBeNull();
    await ctx.db.withTenant(companyId, async (tx) => {
      const r = await tx.execute(sql`select count(*)::int as n from ledger.journal_entries where company_id = ${companyId} and reversal_of_id = ${d.disposal.entryId}`);
      expect((r.rows[0] as { n: number }).n).toBe(1);
    });
    await deleteRun(r3);
    await deleteRun(r2);
  });

  it('disposal: sale with gain and write-off with loss (exact lines)', async () => {
    // Gain: cost 1000, opening acc 400 (period 2026-05), start month 2026-06 > disposal-1 -> run шаардлагагүй
    const g = await create({ cost: '1000.00', acquisitionDate: '2026-05-01', inServiceDate: '2026-05-01', openingAccumulatedDepreciation: '400.00', openingPeriod: '2026-05' });
    await activate(g.id);
    const partnerId = await createPartner(ctx, companyId, { name: 'Худалдан авагч' });
    const dg = (
      await api.post(`/fixed-assets/assets/${g.id}/dispose`, { date: '2026-06-10', type: 'sale', proceeds: '800.00', proceedsAccountId: acc('1201'), partnerId }).expect(201)
    ).body;
    // NBV 600, proceeds 800 -> gain 200
    expect(dg.disposal.gainLoss).toBe('200.00');
    expect(await entryLines(dg.disposal.entryId)).toEqual([
      { code: '2205', debit: '400.00', credit: '0.00', partner_id: null },
      { code: '1201', debit: '800.00', credit: '0.00', partner_id: partnerId },
      { code: '2105', debit: '0.00', credit: '1000.00', partner_id: null },
      { code: '6302', debit: '0.00', credit: '200.00', partner_id: null },
    ]);

    // Write-off with loss: acc 400, NBV 600 -> loss 600
    const w = await create({ cost: '1000.00', acquisitionDate: '2026-05-01', inServiceDate: '2026-05-01', openingAccumulatedDepreciation: '400.00', openingPeriod: '2026-05' });
    await activate(w.id);
    const dw = (await api.post(`/fixed-assets/assets/${w.id}/dispose`, { date: '2026-06-30', type: 'write_off', reason: 'Эвдэрсэн' }).expect(201)).body;
    expect(dw.disposal.gainLoss).toBe('-600.00');
    expect(dw.disposal.reason).toBe('Эвдэрсэн');
    expect(await entryLines(dw.disposal.entryId)).toEqual([
      { code: '2205', debit: '400.00', credit: '0.00', partner_id: null },
      { code: '8302', debit: '600.00', credit: '0.00', partner_id: null },
      { code: '2105', debit: '0.00', credit: '1000.00', partner_id: null },
    ]);
  });

  it('register report math', async () => {
    const companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    const apiB = client(ctx, companyB);
    const cats = (await apiB.get('/fixed-assets/categories').expect(200)).body as { id: string; code: string }[];
    const catId = cats.find((c) => c.code === '2105')!.id;
    const mk = async (code: string, over: Record<string, unknown>) =>
      (await apiB.post('/fixed-assets/assets', { ...body(over), code, categoryId: catId }).expect(201)).body;
    const act = (id: string) => apiB.post(`/fixed-assets/assets/${id}/activate`, { acquisitionPosting: 'none' }).expect(201);
    const a1 = await mk('R1', { cost: '1200.00', openingAccumulatedDepreciation: '120.00', openingTaxAccumulatedDepreciation: '60.00', openingPeriod: '2026-01' });
    const a2 = await mk('R2', { cost: '600.00', acquisitionDate: '2026-03-01', inServiceDate: '2026-03-01' });
    await mk('R3', { cost: '999.00' }); // draft — орохгүй
    await act(a1.id);
    await act(a2.id);
    const runs: [number, { assetId: string; amount: string; tax: string }[]][] = [
      [2, [{ assetId: a1.id, amount: '100.00', tax: '50.00' }]],
      [3, [{ assetId: a1.id, amount: '100.00', tax: '50.00' }]],
      [4, [{ assetId: a1.id, amount: '100.00', tax: '50.00' }, { assetId: a2.id, amount: '50.00', tax: '25.00' }]],
    ];
    await ctx.db.withTenant(companyB, async (tx) => {
      for (const [m, lines] of runs) {
        const runId = randomUUID();
        await tx.execute(
          sql`insert into fixed_assets.depreciation_runs (id, company_id, year, month, status, total_amount, total_tax_amount, posted_by) values (${runId}, ${companyB}, 2026, ${m}, 'posted', '0', '0', ${ctx.userId})`,
        );
        for (const l of lines) {
          await tx.execute(
            sql`insert into fixed_assets.depreciation_lines (company_id, run_id, asset_id, amount, tax_amount, accumulated_after, tax_accumulated_after) values (${companyB}, ${runId}, ${l.assetId}, ${l.amount}, ${l.tax}, '0', '0')`,
          );
        }
      }
    });
    // 2026-03-31: a1 = 120 + 200 = 320; a2 = 0
    let rep = (await apiB.get('/fixed-assets/reports/register?date=2026-03-31').expect(200)).body;
    expect(rep.rows.map((r: { code: string }) => r.code)).toEqual(['R1', 'R2']);
    expect(rep.rows[0].accumulatedDepreciation).toBe('320.00');
    expect(rep.rows[0].netBookValue).toBe('880.00');
    expect(rep.rows[0].taxAccumulatedDepreciation).toBe('160.00');
    expect(rep.totals).toEqual({ cost: '1800.00', accumulatedDepreciation: '320.00', netBookValue: '1480.00', taxAccumulatedDepreciation: '160.00', taxNetBookValue: '1640.00' });
    // 2026-04-15: сар дуусаагүй -> 4-р сарын run орохгүй
    rep = (await apiB.get('/fixed-assets/reports/register?date=2026-04-15').expect(200)).body;
    expect(rep.rows[0].accumulatedDepreciation).toBe('320.00');
    // 2026-04-30: орно
    rep = (await apiB.get('/fixed-assets/reports/register?date=2026-04-30').expect(200)).body;
    expect(rep.rows[0].accumulatedDepreciation).toBe('420.00');
    expect(rep.rows[1].accumulatedDepreciation).toBe('50.00');
    expect(rep.totals.accumulatedDepreciation).toBe('470.00');
    // ашиглалтад орохоос өмнө
    rep = (await apiB.get('/fixed-assets/reports/register?date=2026-02-15').expect(200)).body;
    expect(rep.rows.map((r: { code: string }) => r.code)).toEqual(['R1']);
    // category filter / status filter
    rep = (await apiB.get(`/fixed-assets/reports/register?date=2026-04-30&status=disposed`).expect(200)).body;
    expect(rep.rows).toEqual([]);
    // данснаас хассан: хассан огнооноос өмнөх огноонд орно, дараа нь орохгүй
    await ctx.db.withTenant(companyB, (tx) =>
      tx.execute(
        sql`update fixed_assets.assets set status = 'disposed', disposal_date = '2026-06-01', disposal_type = 'write_off' where id = ${a2.id}`,
      ),
    );
    expect((await apiB.get('/fixed-assets/reports/register?date=2026-05-31').expect(200)).body.rows.length).toBe(2);
    expect((await apiB.get('/fixed-assets/reports/register?date=2026-06-01').expect(200)).body.rows.length).toBe(1);
  });
});
