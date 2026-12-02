import { sql } from 'drizzle-orm';
import { InventorySettingsService } from '../../src/modules/inventory/settings/inventory-settings.service';
import { accountIds, type Client, client, createCompany, createPartner, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createInventoryTestApp, destroyInventoryTestApp, insertItem, insertWarehouse } from './inventory-test-app';

jest.setTimeout(90_000);

interface LineDto {
  itemId: string;
  quantity: string;
  countedQuantity: string | null;
  systemQuantity: string | null;
  unitCost: string | null;
  amount: string | null;
}
interface DocDto {
  id: string;
  number: string | null;
  status: string;
  type: string;
  totalAmount: string | null;
  journalEntryId: string | null;
  reversalEntryId: string | null;
  lines: LineDto[];
}
interface EntryDto {
  id: string;
  status: string;
  source: string;
  reversedById: string | null;
  lines: { accountCode: string; debit: string; credit: string; partnerId?: string | null }[];
}

describe('Inventory: documents, posting, costing (e2e)', () => {
  let ctx: LedgerTestContext;
  let co: string; // weighted_average
  let fo: string; // fifo
  let A: Client;
  let F: Client;
  let acc: (code: string) => string;
  let facc: (code: string) => string;

  const bal = async (company: string, itemId: string, whId: string) =>
    ctx.db.withTenant(company, async (tx) => {
      const r = await tx.execute<{ quantity: string; amount: string }>(
        sql`select quantity, amount from inventory.stock_balances where company_id = ${company} and item_id = ${itemId} and warehouse_id = ${whId}`,
      );
      return r.rows[0] ? `${r.rows[0].quantity}/${r.rows[0].amount}` : 'none';
    });
  const layers = async (company: string, itemId: string) =>
    ctx.db.withTenant(company, async (tx) => {
      const r = await tx.execute<{ remaining_quantity: string }>(
        sql`select remaining_quantity from inventory.cost_layers where company_id = ${company} and item_id = ${itemId} order by seq`,
      );
      return r.rows.map((x) => Number(x.remaining_quantity));
    });
  const entry = async (c: Client, id: string) => (await c.get(`/ledger/journal-entries/${id}`).expect(200)).body as EntryDto;

  const mk = (api: Client, b: object, status = 201) => api.post('/inventory/documents', b).expect(status);
  const post = async (api: Client, id: string) => (await api.post(`/inventory/documents/${id}/post`).expect(200)).body as DocDto;
  const receiptBody = (wh: string, item: string, qty: string, cost: string, date: string, counter: string, partnerId: string | null = null) => ({
    type: 'receipt',
    date,
    warehouseId: wh,
    counterAccountId: counter,
    partnerId,
    lines: [{ itemId: item, quantity: qty, unitCost: cost }],
  });
  const issueBody = (wh: string, item: string, qty: string, date: string, counter: string) => ({
    type: 'issue',
    date,
    warehouseId: wh,
    counterAccountId: counter,
    lines: [{ itemId: item, quantity: qty }],
  });
  const doPost = async (api: Client, b: object) => post(api, ((await mk(api, b)).body as DocDto).id);

  let wh1: string;
  let wh2: string;
  let x: string;
  let y: string;
  let partner: string;
  let fwh1: string;
  let fwh2: string;
  let fx: string;

  beforeAll(async () => {
    ctx = await createInventoryTestApp();
    co = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'WA ХХК' });
    fo = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'FIFO ХХК' });
    A = client(ctx, co);
    F = client(ctx, fo);
    acc = await accountIds(A);
    facc = await accountIds(F);
    const settings = ctx.app.get(InventorySettingsService);
    for (const c of [co, fo]) await ctx.db.withTenant(c, (tx) => settings.ensure(tx, c));
    await ctx.db.withTenant(fo, (tx) => tx.execute(sql`update inventory.settings set costing_method = 'fifo' where company_id = ${fo}`));
    wh1 = await insertWarehouse(ctx, co, 'W1');
    wh2 = await insertWarehouse(ctx, co, 'W2');
    x = await insertItem(ctx, co, { code: 'X' });
    y = await insertItem(ctx, co, { code: 'Y' });
    partner = await createPartner(ctx, co, { name: 'Нийлүүлэгч ХХК' });
    fwh1 = await insertWarehouse(ctx, fo, 'W1');
    fwh2 = await insertWarehouse(ctx, fo, 'W2');
    fx = await insertItem(ctx, fo, { code: 'FX' });
  });
  afterAll(() => destroyInventoryTestApp(ctx));

  // ------------------------------------------------------------------ weighted average
  let r1: DocDto;
  let r2: DocDto;
  let i1: DocDto;
  let t1: DocDto;
  let a1: DocDto;
  let a2: DocDto;

  it('draft: CRUD, validation, roles', async () => {
    const d = (await mk(A, receiptBody(wh1, x, '1', '10', '2026-01-02', acc('3101')))).body as DocDto;
    expect(d.number).toBeNull();
    expect(d.status).toBe('draft');
    expect(d.lines[0].amount).toBe('10.00');
    await A.put(`/inventory/documents/${d.id}`, receiptBody(wh1, x, '2', '10', '2026-01-02', acc('3101'))).expect(200);
    expect(((await A.get(`/inventory/documents/${d.id}`).expect(200)).body as DocDto).totalAmount).toBe('20.00');
    const list = (await A.get(`/inventory/documents?itemId=${x}&status=draft`).expect(200)).body as { items: DocDto[]; total: number };
    expect(list.total).toBe(1);
    await A.del(`/inventory/documents/${d.id}`).expect(204);
    await A.get(`/inventory/documents/${d.id}`).expect(404);

    // validation
    await mk(A, receiptBody(wh1, x, '1', '10', '2026-01-02', acc('1500')), 400); // group account
    await mk(A, receiptBody(wh1, y, '1', '10', '2026-01-02', acc('3101'), '00000000-0000-4000-8000-000000000000'), 400); // partner
    await mk(A, { type: 'transfer', date: '2026-01-02', warehouseId: wh1, toWarehouseId: wh1, lines: [{ itemId: x, quantity: '1' }] }, 400);
    await mk(A, receiptBody(fwh1, x, '1', '10', '2026-01-02', acc('3101')), 400); // other company's warehouse
    // roles
    await client(ctx, co, 'viewer').post('/inventory/documents', receiptBody(wh1, x, '1', '10', '2026-01-02', acc('3101'))).expect(403);
    await client(ctx, co, 'accountant').post('/inventory/documents', receiptBody(wh1, x, '1', '10', '2026-01-02', acc('3101'))).expect(201);
    await client(ctx, co, 'viewer').get('/inventory/documents').expect(200);
  });

  it('receipt: balance + journal with partner; posted doc is immutable', async () => {
    r1 = await doPost(A, receiptBody(wh1, x, '10', '100', '2026-01-05', acc('3101'), partner));
    expect(r1.number).toBe('ОР-2026-00001');
    expect(r1.totalAmount).toBe('1000.00');
    expect(await bal(co, x, wh1)).toBe('10.0000/1000.00');
    const e = await entry(A, r1.journalEntryId!);
    expect(e.source).toBe('inventory');
    expect(e.lines.find((l) => l.accountCode === '1504')).toMatchObject({ debit: '1000.00', credit: '0.00' });
    expect(e.lines.find((l) => l.accountCode === '3101')).toMatchObject({ debit: '0.00', credit: '1000.00', partnerId: partner });
    await A.put(`/inventory/documents/${r1.id}`, receiptBody(wh1, x, '1', '1', '2026-01-05', acc('3101'))).expect(409);
    await A.del(`/inventory/documents/${r1.id}`).expect(409);
    await A.post(`/inventory/documents/${r1.id}/post`).expect(409);
    r2 = await doPost(A, receiptBody(wh1, x, '10', '120', '2026-01-06', acc('3101')));
    expect(r2.number).toBe('ОР-2026-00002');
    expect(await bal(co, x, wh1)).toBe('20.0000/2200.00');
  });

  it('issue: weighted average cost, insufficient stock, back-dating', async () => {
    i1 = await doPost(A, issueBody(wh1, x, '5', '2026-01-10', acc('7101')));
    expect(i1.number).toBe('ЗР-2026-00001');
    expect(i1.lines[0]).toMatchObject({ unitCost: '110.000000', amount: '550.00' });
    expect(await bal(co, x, wh1)).toBe('15.0000/1650.00');
    const e = await entry(A, i1.journalEntryId!);
    expect(e.lines.find((l) => l.accountCode === '7101')).toMatchObject({ debit: '550.00' });
    expect(e.lines.find((l) => l.accountCode === '1504')).toMatchObject({ credit: '550.00' });

    const big = (await mk(A, issueBody(wh1, x, '100', '2026-01-11', acc('7101')))).body as DocDto;
    const res = await A.post(`/inventory/documents/${big.id}/post`).expect(409);
    expect(JSON.stringify(res.body)).toContain('X');
    expect(await bal(co, x, wh1)).toBe('15.0000/1650.00');
    const back = (await mk(A, issueBody(wh1, x, '1', '2026-01-08', acc('7101')))).body as DocDto;
    await A.post(`/inventory/documents/${back.id}/post`).expect(409);
    await A.del(`/inventory/documents/${big.id}`).expect(204);
    await A.del(`/inventory/documents/${back.id}`).expect(204);
  });

  it('transfer moves cost without a journal entry', async () => {
    t1 = await doPost(A, {
      type: 'transfer',
      date: '2026-01-11',
      warehouseId: wh1,
      toWarehouseId: wh2,
      lines: [{ itemId: x, quantity: '5' }],
    });
    expect(t1.number).toBe('ШЛ-2026-00001');
    expect(t1.journalEntryId).toBeNull();
    expect(await bal(co, x, wh1)).toBe('10.0000/1100.00');
    expect(await bal(co, x, wh2)).toBe('5.0000/550.00');
  });

  it('adjustment: shortage and surplus journals', async () => {
    a1 = await doPost(A, { type: 'adjustment', date: '2026-01-12', warehouseId: wh1, lines: [{ itemId: x, countedQuantity: '8' }] });
    expect(a1.number).toBe('ТЛ-2026-00001');
    expect(a1.lines[0]).toMatchObject({ systemQuantity: '10.0000', quantity: '-2.0000', amount: '-220.00' });
    const e1 = await entry(A, a1.journalEntryId!);
    expect(e1.lines.find((l) => l.accountCode === '8209')).toMatchObject({ debit: '220.00' });
    expect(e1.lines.find((l) => l.accountCode === '1504')).toMatchObject({ credit: '220.00' });
    expect(await bal(co, x, wh1)).toBe('8.0000/880.00');

    a2 = await doPost(A, { type: 'adjustment', date: '2026-01-13', warehouseId: wh1, lines: [{ itemId: x, countedQuantity: '11' }] });
    expect(a2.lines[0]).toMatchObject({ systemQuantity: '8.0000', quantity: '3.0000', unitCost: '110.000000', amount: '330.00' });
    const e2 = await entry(A, a2.journalEntryId!);
    expect(e2.lines.find((l) => l.accountCode === '1504')).toMatchObject({ debit: '330.00' });
    expect(e2.lines.find((l) => l.accountCode === '6209')).toMatchObject({ credit: '330.00' });
    expect(await bal(co, x, wh1)).toBe('11.0000/1210.00');

    // үлдэгдэлгүй барааны илүүдэл, өртөггүй -> 400
    const bad = (await mk(A, { type: 'adjustment', date: '2026-01-13', warehouseId: wh1, lines: [{ itemId: y, countedQuantity: '2' }] })).body as DocDto;
    await A.post(`/inventory/documents/${bad.id}/post`).expect(400);
    await A.del(`/inventory/documents/${bad.id}`).expect(204);
  });

  it('cancel: older document with later movements → 409; latest first restores everything', async () => {
    await A.post(`/inventory/documents/${r2.id}/cancel`, { date: '2026-01-14' }).expect(409);
    await A.post(`/inventory/documents/${t1.id}/cancel`, { date: '2026-01-14' }).expect(409);
    await A.post(`/inventory/documents/${a1.id}/cancel`, { date: '2026-01-14' }).expect(409);

    const c2 = (await A.post(`/inventory/documents/${a2.id}/cancel`, { date: '2026-01-14', reason: 'тест' }).expect(200)).body as DocDto;
    expect(c2.status).toBe('cancelled');
    expect(await bal(co, x, wh1)).toBe('8.0000/880.00');
    const orig = await entry(A, a2.journalEntryId!);
    expect(orig.status).toBe('reversed');
    expect(orig.reversedById).toBe(c2.reversalEntryId);
    await A.post(`/inventory/documents/${a2.id}/cancel`, { date: '2026-01-14' }).expect(409);

    await A.post(`/inventory/documents/${a1.id}/cancel`, { date: '2026-01-14' }).expect(200);
    await A.post(`/inventory/documents/${t1.id}/cancel`, { date: '2026-01-14' }).expect(200);
    expect(await bal(co, x, wh1)).toBe('15.0000/1650.00');
    expect(await bal(co, x, wh2)).toBe('0.0000/0.00');
    await A.post(`/inventory/documents/${i1.id}/cancel`, { date: '2026-01-14' }).expect(200);
    await A.post(`/inventory/documents/${r2.id}/cancel`, { date: '2026-01-14' }).expect(200);
    expect(await bal(co, x, wh1)).toBe('10.0000/1000.00');
  });

  it('weighted average: exact remainder on full issue', async () => {
    await doPost(A, receiptBody(wh2, y, '3', '33.333333', '2026-01-20', acc('3101')));
    expect(await bal(co, y, wh2)).toBe('3.0000/100.00');
    const amts: string[] = [];
    for (let i = 0; i < 3; i++) amts.push((await doPost(A, issueBody(wh2, y, '1', '2026-01-21', acc('7101')))).lines[0].amount!);
    expect(amts).toEqual(['33.33', '33.34', '33.33']);
    expect(await bal(co, y, wh2)).toBe('0.0000/0.00');
  });

  it('numbering is per type, filters work', async () => {
    const n = await doPost(A, receiptBody(wh1, x, '1', '100', '2026-02-01', acc('3101')));
    expect(n.number).toBe('ОР-2026-00004');
    const list = (await A.get(`/inventory/documents?type=receipt&search=ОР-2026&warehouseId=${wh1}`).expect(200)).body as { items: { number: string }[] };
    expect(list.items.length).toBeGreaterThanOrEqual(3);
  });

  it('closed period: post → 400 and the number is not consumed', async () => {
    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    const mar = periods.find((p) => p.month === 3)!;
    const dRec = (await mk(A, receiptBody(wh1, x, '1', '100', '2026-03-10', acc('3101')))).body as DocDto;
    const dTr = (await mk(A, { type: 'transfer', date: '2026-03-10', warehouseId: wh1, toWarehouseId: wh2, lines: [{ itemId: x, quantity: '1' }] })).body as DocDto;
    await A.post(`/ledger/periods/${mar.id}/close`).expect(200);
    await A.post(`/inventory/documents/${dRec.id}/post`).expect(400);
    await A.post(`/inventory/documents/${dTr.id}/post`).expect(400); // журналгүй ч гэсэн
    await A.post(`/ledger/periods/${mar.id}/reopen`).expect(200);
    const p = await post(A, dRec.id);
    expect(p.number).toBe('ОР-2026-00005');
  });

  // ------------------------------------------------------------------ FIFO
  it('fifo: layers consumed oldest first, cancel restores layers', async () => {
    const ra = await doPost(F, receiptBody(fwh1, fx, '10', '10', '2026-01-05', facc('3101')));
    const rb = await doPost(F, receiptBody(fwh1, fx, '10', '12', '2026-01-06', facc('3101')));
    const iss = await doPost(F, issueBody(fwh1, fx, '15', '2026-01-07', facc('7101')));
    expect(iss.lines[0]).toMatchObject({ amount: '160.00', unitCost: '10.666667' });
    expect(await bal(fo, fx, fwh1)).toBe('5.0000/60.00');
    expect(await layers(fo, fx)).toEqual([0, 5]);
    const e = await entry(F, iss.journalEntryId!);
    expect(e.lines.find((l) => l.accountCode === '1504')).toMatchObject({ credit: '160.00' });

    // transfer keeps layer cost: 5 @ 12 -> wh2
    const tr = await doPost(F, { type: 'transfer', date: '2026-01-08', warehouseId: fwh1, toWarehouseId: fwh2, lines: [{ itemId: fx, quantity: '2' }] });
    expect(tr.lines[0].amount).toBe('24.00');
    const iss2 = await doPost(F, issueBody(fwh2, fx, '2', '2026-01-09', facc('7101')));
    expect(iss2.lines[0].amount).toBe('24.00');
    await F.post(`/inventory/documents/${iss2.id}/cancel`, { date: '2026-01-09' }).expect(200);
    await F.post(`/inventory/documents/${tr.id}/cancel`, { date: '2026-01-09' }).expect(200);

    // receipt B has consumed layers -> cannot cancel (later movements)
    await F.post(`/inventory/documents/${rb.id}/cancel`, { date: '2026-01-10' }).expect(409);
    await F.post(`/inventory/documents/${iss.id}/cancel`, { date: '2026-01-10' }).expect(200);
    expect(await layers(fo, fx)).toEqual([10, 10, 0]); // 3-р давхарга = цуцлагдсан шилжүүлгийн (хаагдсан)
    expect(await bal(fo, fx, fwh1)).toBe('20.0000/220.00');
    await F.post(`/inventory/documents/${rb.id}/cancel`, { date: '2026-01-10' }).expect(200);
    await F.post(`/inventory/documents/${ra.id}/cancel`, { date: '2026-01-10' }).expect(200);
    expect(await bal(fo, fx, fwh1)).toBe('0.0000/0.00');
  });
});
