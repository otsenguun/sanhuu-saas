import { sql } from 'drizzle-orm';
import { InventoryModule } from '../../src/modules/inventory/inventory.module';
import { StatementsModule } from '../../src/modules/statements/statements.module';
import { InventorySettingsService } from '../../src/modules/inventory/settings/inventory-settings.service';
import { accountIds, type Client, client, createCompany, createLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';
import { destroyInventoryTestApp, insertItem, insertWarehouse } from './inventory-test-app';

jest.setTimeout(90_000);

interface DocDto {
  id: string;
  number: string | null;
  status: string;
  isOpening: boolean;
  totalAmount: string | null;
  journalEntryId: string | null;
  reversalEntryId: string | null;
  lines: { quantity: string; unitCost: string | null; amount: string | null }[];
}
interface Overview {
  documents: { id: string; status: string; isOpening: boolean }[];
  reconciliation: { account: { code: string }; stockAmount: string; ledgerAmount: string; difference: string }[];
  ledgerOpeningDate: string | null;
}

describe('Inventory opening balances (e2e)', () => {
  let ctx: LedgerTestContext;
  let co: string;
  let fo: string;
  let A: Client;
  let F: Client;
  let acc: (code: string) => string;
  let wh1: string;
  let wh2: string;
  let x: string;
  let y: string;
  let fwh: string;
  let fx: string;

  const entryCount = (c: string) =>
    ctx.db.withTenant(c, async (tx) => {
      const r = await tx.execute<{ n: string }>(sql`select count(*) n from ledger.journal_entries where company_id = ${c}`);
      return Number(r.rows[0].n);
    });
  const balance = async (c: Client, date: string) =>
    (await c.get(`/inventory/reports/balance?date=${date}`).expect(200)).body as {
      rows: { itemId: string; warehouseId: string; quantity: string; amount: string }[];
    };
  const open = (c: Client, b: object, status = 201) => c.post('/inventory/opening-balances', b).expect(status);

  beforeAll(async () => {
    process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_inventory_test';
    ctx = await createLedgerTestApp({ imports: [InventoryModule, StatementsModule] });
    co = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Opening ХХК' });
    fo = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Opening FIFO ХХК' });
    A = client(ctx, co);
    F = client(ctx, fo);
    acc = await accountIds(A);
    const settings = ctx.app.get(InventorySettingsService);
    for (const c of [co, fo]) await ctx.db.withTenant(c, (tx) => settings.ensure(tx, c));
    await ctx.db.withTenant(fo, (tx) => tx.execute(sql`update inventory.settings set costing_method = 'fifo' where company_id = ${fo}`));
    wh1 = await insertWarehouse(ctx, co, 'W1');
    wh2 = await insertWarehouse(ctx, co, 'W2');
    x = await insertItem(ctx, co, { code: 'X' });
    y = await insertItem(ctx, co, { code: 'Y' });
    fwh = await insertWarehouse(ctx, fo, 'W1');
    fx = await insertItem(ctx, fo, { code: 'FX' });
  });
  afterAll(() => destroyInventoryTestApp(ctx));

  let d1: DocDto;
  let d2: DocDto;

  it('creates posted opening documents without journal entries', async () => {
    const before = await entryCount(co);
    d1 = (await open(A, { warehouseId: wh1, date: '2026-01-01', lines: [{ itemId: x, quantity: '10', unitCost: '5.5' }, { itemId: y, quantity: '2', unitCost: '100' }] })).body;
    d2 = (await open(A, { warehouseId: wh2, date: '2026-01-01', lines: [{ itemId: x, quantity: '4', unitCost: '6' }] })).body;
    expect(d1.isOpening).toBe(true);
    expect(d1.status).toBe('posted');
    expect(d1.number).toMatch(/^ОР-2026-/);
    expect(d1.journalEntryId).toBeNull();
    expect(d1.totalAmount).toBe('255.00');
    expect(await entryCount(co)).toBe(before);
    const rows = (await balance(A, '2026-01-31')).rows;
    const r = (i: string, w: string) => rows.find((q) => q.itemId === i && q.warehouseId === w)!;
    expect(Number(r(x, wh1).quantity)).toBe(10);
    expect(Number(r(x, wh1).amount)).toBe(55);
    expect(Number(r(y, wh1).amount)).toBe(200);
    expect(Number(r(x, wh2).amount)).toBe(24);
  });

  it('rejects duplicates (400), existing movements (409), PUT/DELETE (409), bad roles', async () => {
    await open(A, { warehouseId: wh1, date: '2026-01-01', lines: [{ itemId: x, quantity: '1', unitCost: '1' }, { itemId: x, quantity: '1', unitCost: '1' }] }, 400);
    const res = await open(A, { warehouseId: wh1, date: '2026-01-02', lines: [{ itemId: x, quantity: '1', unitCost: '1' }] }, 409);
    expect(JSON.stringify(res.body.message)).toContain('X');
    await open(A, { warehouseId: wh1, date: '2030-01-01', lines: [{ itemId: x, quantity: '1', unitCost: '1' }] }, 400);
    await A.put(`/inventory/documents/${d1.id}`, { type: 'receipt', date: '2026-01-01', warehouseId: wh1, counterAccountId: acc('3101'), lines: [{ itemId: x, quantity: '1', unitCost: '1' }] }).expect(409);
    await A.del(`/inventory/documents/${d1.id}`).expect(409);
    await client(ctx, co, 'viewer').post('/inventory/opening-balances', { warehouseId: wh1, date: '2026-01-01', lines: [] }).expect(403);
    await client(ctx, co, 'viewer').get('/inventory/opening-balances').expect(200);
  });

  it('reconciles against the financial opening balance', async () => {
    const ol = (accountId: string, debit: string, credit: string) => ({ accountId, debit, credit });
    await A.put('/statements/opening-balances', { date: '2026-01-01', lines: [ol(acc('1504'), '300.00', '0'), ol(acc('5101'), '0', '300.00')] }).expect(200);
    const ov = (await A.get('/inventory/opening-balances').expect(200)).body as Overview;
    expect(ov.ledgerOpeningDate).toBe('2026-01-01');
    expect(ov.documents).toHaveLength(2);
    const row = ov.reconciliation.find((r) => r.account.code === '1504')!;
    expect(row).toMatchObject({ stockAmount: '279.00', ledgerAmount: '300.00', difference: '-21.00' });
  });

  it('cancel works (also in a closed period), restores zero stock, no journal reversal', async () => {
    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    await A.post(`/ledger/periods/${periods.find((p) => p.month === 1)!.id}/close`).expect(200);
    const c = (await A.post(`/inventory/documents/${d2.id}/cancel`, { date: '2026-01-01' }).expect(200)).body as DocDto;
    expect(c.status).toBe('cancelled');
    expect(c.reversalEntryId).toBeNull();
    const rows = (await balance(A, '2026-01-31')).rows.filter((q) => q.warehouseId === wh2);
    expect(rows.every((q) => Number(q.quantity) === 0 && Number(q.amount) === 0)).toBe(true);
    const ov = (await A.get('/inventory/opening-balances').expect(200)).body as Overview;
    expect(ov.reconciliation.find((r) => r.account.code === '1504')!.stockAmount).toBe('255.00');
    expect(ov.documents.find((q) => q.id === d2.id)!.status).toBe('cancelled');
  });

  it('cancel is blocked by later movements (409)', async () => {
    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    await A.post(`/ledger/periods/${periods.find((p) => p.month === 1)!.id}/reopen`).expect(200);
    await A.post('/inventory/documents', { type: 'issue', date: '2026-01-05', warehouseId: wh1, counterAccountId: acc('6101') ?? acc('5101'), lines: [{ itemId: x, quantity: '1' }] }).then(async (r) => {
      if (r.status === 201) await A.post(`/inventory/documents/${r.body.id}/post`).expect(200);
      else throw new Error(JSON.stringify(r.body));
    });
    await A.post(`/inventory/documents/${d1.id}/cancel`, { date: '2026-01-06' }).expect(409);
  });

  it('cancel with a later date, then re-enter at the original date succeeds', async () => {
    const z = await insertItem(ctx, co, { code: 'Z' });
    const o1 = (await open(A, { warehouseId: wh1, date: '2025-12-31', lines: [{ itemId: z, quantity: '3', unitCost: '10' }] }).catch(() => null)) as { body: DocDto } | null;
    // 2025 оны үе бүртгэгдээгүй бол 2026-01-01 дээр шалгана
    const date = o1 ? '2025-12-31' : '2026-01-01';
    const first = o1 ? o1.body : (await open(A, { warehouseId: wh1, date, lines: [{ itemId: z, quantity: '3', unitCost: '10' }] })).body;
    await A.post(`/inventory/documents/${first.id}/cancel`, { date: '2026-06-30' }).expect(200);
    await open(A, { warehouseId: wh1, date, lines: [{ itemId: z, quantity: '5', unitCost: '10' }] });
    const r = (await balance(A, '2026-12-31')).rows.find((q) => q.itemId === z && q.warehouseId === wh1)!;
    expect(Number(r.quantity)).toBe(5);
    expect(Number(r.amount)).toBe(50);
  });

  it('fifo: opening creates a cost layer consumed by a later issue', async () => {
    const o = (await open(F, { warehouseId: fwh, date: '2026-01-01', lines: [{ itemId: fx, quantity: '10', unitCost: '3' }] })).body as DocDto;
    expect(o.status).toBe('posted');
    const fa = await accountIds(F);
    const iss = (await F.post('/inventory/documents', { type: 'issue', date: '2026-01-10', warehouseId: fwh, counterAccountId: fa('5101'), lines: [{ itemId: fx, quantity: '4' }] }).expect(201)).body as DocDto;
    const p = (await F.post(`/inventory/documents/${iss.id}/post`).expect(200)).body as DocDto;
    expect(p.lines[0].amount).toBe('12.00');
    const rem = await ctx.db.withTenant(fo, async (tx) => (await tx.execute<{ r: string }>(sql`select remaining_quantity r from inventory.cost_layers where company_id = ${fo}`)).rows.map((q) => Number(q.r)));
    expect(rem).toEqual([6]);
  });
});
