import { sql } from 'drizzle-orm';
import { type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createInventoryTestApp, destroyInventoryTestApp, insertItem, insertWarehouse } from './inventory-test-app';

jest.setTimeout(60_000);

/**
 * Хөдөлгөөнийг SQL-ээр шууд оруулна (В-ийн posting-аас хамааралгүй). Үлдэгдэл (бараа × агуулах) тус бүрийн
 * balance_*-ийг тестэд өөрөө тооцож тогтвортой байлгана.
 *
 *  #1 01-05 ОР  W1 X +10 @10 = +100  → 10/100
 *  #2 01-10 ОР  W1 Y +5  @20 = +100  → 5/100
 *  #3 02-01 ЗР  W1 X -4  @10 = -40   → 6/60
 *  #4 02-10 ШЛ  W1 X -2 -20 → 4/40 ; W2 X +2 +20 → 2/20
 *  #5 02-20 ОР  W1 X +3  @12 = +36   → 7/76
 *  #6 03-05 ЗР  W1 Y -5  @20 = -100  → 0/0
 */
describe('Inventory reports (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyId: string;
  let C: Client;
  let X: string, Y: string, W1: string, W2: string;
  const bal = new Map<string, { q: number; a: number }>();
  let docNo = 0;

  async function doc(type: string, date: string, wh: string, moves: { item: string; wh: string; q: number; amt: number }[]) {
    const number = `T-${type}-${++docNo}`;
    await ctx.db.withTenant(companyId, async (tx) => {
      const d = await tx.execute<{ id: string }>(
        sql`insert into inventory.documents (company_id, type, number, date, status, warehouse_id, description, created_by) values (${companyId}, ${type}, ${number}, ${date}, 'posted', ${wh}, ${'Тайлбар ' + number}, ${ctx.userId}) returning id`,
      );
      let ln = 0;
      for (const m of moves) {
        const l = await tx.execute<{ id: string }>(
          sql`insert into inventory.document_lines (company_id, document_id, line_no, item_id, quantity) values (${companyId}, ${d.rows[0].id}, ${++ln}, ${m.item}, ${Math.abs(m.q)}) returning id`,
        );
        const k = `${m.item}|${m.wh}`;
        const b = bal.get(k) ?? { q: 0, a: 0 };
        b.q += m.q;
        b.a = Math.round((b.a + m.amt) * 100) / 100;
        bal.set(k, b);
        await tx.execute(
          sql`insert into inventory.movements (company_id, item_id, warehouse_id, document_id, document_line_id, date, quantity, unit_cost, amount, balance_quantity, balance_amount)
              values (${companyId}, ${m.item}, ${m.wh}, ${d.rows[0].id}, ${l.rows[0].id}, ${date}, ${m.q}, ${Math.abs(m.amt / m.q)}, ${m.amt}, ${b.q}, ${b.a})`,
        );
      }
    });
    return number;
  }

  beforeAll(async () => {
    ctx = await createInventoryTestApp();
    companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    C = client(ctx, companyId);
    X = await insertItem(ctx, companyId, { code: 'X-1', name: 'Бараа Икс' });
    Y = await insertItem(ctx, companyId, { code: 'Y-1', name: 'Бараа Игрек' });
    W1 = await insertWarehouse(ctx, companyId, 'W1');
    W2 = await insertWarehouse(ctx, companyId, 'W2');
    await doc('receipt', '2026-01-05', W1, [{ item: X, wh: W1, q: 10, amt: 100 }]);
    await doc('receipt', '2026-01-10', W1, [{ item: Y, wh: W1, q: 5, amt: 100 }]);
    await doc('issue', '2026-02-01', W1, [{ item: X, wh: W1, q: -4, amt: -40 }]);
    await doc('transfer', '2026-02-10', W1, [
      { item: X, wh: W1, q: -2, amt: -20 },
      { item: X, wh: W2, q: 2, amt: 20 },
    ]);
    await doc('receipt', '2026-02-20', W1, [{ item: X, wh: W1, q: 3, amt: 36 }]);
    await doc('issue', '2026-03-05', W1, [{ item: Y, wh: W1, q: -5, amt: -100 }]);
  });
  afterAll(() => destroyInventoryTestApp(ctx));

  type BRow = { itemCode: string; warehouseCode: string; quantity: string; amount: string; averageCost: string | null };
  const balance = async (qs: string) => (await C.get(`/inventory/reports/balance?${qs}`).expect(200)).body as { rows: BRow[]; totalAmount: string };
  const summary = async (qs: string) => (await C.get(`/inventory/reports/summary?${qs}`).expect(200)).body;

  it('balance as of a date uses the last movement per item x warehouse', async () => {
    const r = await balance('date=2026-02-15');
    expect(r.rows.map((x) => [x.itemCode, x.warehouseCode, x.quantity, x.amount, x.averageCost])).toEqual([
      ['X-1', 'W1', '4.0000', '40.00', '10.000000'],
      ['X-1', 'W2', '2.0000', '20.00', '10.000000'],
      ['Y-1', 'W1', '5.0000', '100.00', '20.000000'],
    ]);
    expect(r.totalAmount).toBe('160.00');

    const end = await balance('date=2026-03-31');
    expect(end.rows.map((x) => [x.itemCode, x.warehouseCode, x.quantity, x.amount])).toEqual([
      ['X-1', 'W1', '7.0000', '76.00'],
      ['X-1', 'W2', '2.0000', '20.00'],
    ]); // Y нулийн үлдэгдэлтэй тул орхино
    expect(end.rows[0].averageCost).toBe('10.857143');
    expect(end.totalAmount).toBe('96.00');

    expect((await balance('date=2026-01-01')).rows).toEqual([]);
  });

  it('balance filters: warehouse, item, search', async () => {
    expect((await balance(`date=2026-02-15&warehouseId=${W2}`)).rows.map((x) => x.itemCode)).toEqual(['X-1']);
    expect((await balance(`date=2026-02-15&itemId=${Y}`)).totalAmount).toBe('100.00');
    expect((await balance('date=2026-02-15&search=игрек')).rows.map((x) => x.itemCode)).toEqual(['Y-1']);
    expect((await balance('date=2026-02-15&search=Y-')).rows).toHaveLength(1);
  });

  it('summary: opening + in - out = closing = balance as of to', async () => {
    const s = await summary('from=2026-02-01&to=2026-02-28');
    const x = s.rows.find((r: { itemCode: string }) => r.itemCode === 'X-1');
    // transfer нь нэгтгэсэн үед орлого, зарлага хоёуланд орно
    expect(x).toMatchObject({
      openingQuantity: '10.0000',
      openingAmount: '100.00',
      inQuantity: '5.0000',
      inAmount: '56.00',
      outQuantity: '6.0000',
      outAmount: '60.00',
      closingQuantity: '9.0000',
      closingAmount: '96.00',
    });
    const y = s.rows.find((r: { itemCode: string }) => r.itemCode === 'Y-1');
    expect(y).toMatchObject({ openingQuantity: '5.0000', inQuantity: '0.0000', outQuantity: '0.0000', closingQuantity: '5.0000', closingAmount: '100.00' });
    expect(s.totals).toEqual({ openingAmount: '200.00', inAmount: '56.00', outAmount: '60.00', closingAmount: '196.00' });

    // closing == balance as of `to`
    const b = await balance('date=2026-02-28');
    expect(b.totalAmount).toBe(s.totals.closingAmount);
    for (const row of s.rows as { itemCode: string; closingQuantity: string; closingAmount: string }[]) {
      const mine = b.rows.filter((r) => r.itemCode === row.itemCode);
      expect(mine.reduce((a, r) => a + Number(r.quantity), 0).toFixed(4)).toBe(row.closingQuantity);
      expect(mine.reduce((a, r) => a + Number(r.amount), 0).toFixed(2)).toBe(row.closingAmount);
    }
  });

  it('summary for one warehouse and for a later range', async () => {
    const w1 = await summary(`from=2026-02-01&to=2026-02-28&warehouseId=${W1}`);
    const x = w1.rows.find((r: { itemCode: string }) => r.itemCode === 'X-1');
    expect(x).toMatchObject({ openingQuantity: '10.0000', inQuantity: '3.0000', inAmount: '36.00', outQuantity: '6.0000', outAmount: '60.00', closingQuantity: '7.0000', closingAmount: '76.00' });
    expect(w1.warehouseId).toBe(W1);

    const mar = await summary('from=2026-03-01&to=2026-03-31');
    expect(mar.rows.map((r: { itemCode: string; closingAmount: string }) => [r.itemCode, r.closingAmount])).toEqual([
      ['X-1', '96.00'],
      ['Y-1', '0.00'],
    ]);
    // огт хөдөлгөөнгүй, үлдэгдэлгүй үе → хоосон
    expect((await summary('from=2025-01-01&to=2025-12-31')).rows).toEqual([]);
  });

  it('item card: all warehouses uses cross-warehouse running balance', async () => {
    const r = (await C.get(`/inventory/reports/item-card?itemId=${X}&from=2026-01-01&to=2026-03-31`).expect(200)).body;
    expect(r).toMatchObject({ itemCode: 'X-1', openingQuantity: '0.0000', openingAmount: '0.00', closingQuantity: '9.0000', closingAmount: '96.00', warehouseId: null });
    expect(r.rows.map((x: { date: string; documentType: string; inQuantity: string | null; outQuantity: string | null; balanceQuantity: string; balanceAmount: string; warehouseCode: string }) => [
      x.date, x.documentType, x.warehouseCode, x.inQuantity, x.outQuantity, x.balanceQuantity, x.balanceAmount,
    ])).toEqual([
      ['2026-01-05', 'receipt', 'W1', '10.0000', null, '10.0000', '100.00'],
      ['2026-02-01', 'issue', 'W1', null, '4.0000', '6.0000', '60.00'],
      ['2026-02-10', 'transfer', 'W1', null, '2.0000', '4.0000', '40.00'],
      ['2026-02-10', 'transfer', 'W2', '2.0000', null, '6.0000', '60.00'],
      ['2026-02-20', 'receipt', 'W1', '3.0000', null, '9.0000', '96.00'],
    ]);
    expect(r.rows[0].documentNumber).toMatch(/^T-receipt-/);
    expect(r.rows[0].unitCost).toBe('10.000000');
    expect(r.rows[0].amount).toBe('100.00');
  });

  it('item card: single warehouse with non-zero opening', async () => {
    const r = (await C.get(`/inventory/reports/item-card?itemId=${X}&warehouseId=${W1}&from=2026-02-01&to=2026-02-28`).expect(200)).body;
    expect(r).toMatchObject({ openingQuantity: '10.0000', openingAmount: '100.00', closingQuantity: '7.0000', closingAmount: '76.00', warehouseId: W1 });
    expect(r.rows.map((x: { balanceQuantity: string }) => x.balanceQuantity)).toEqual(['6.0000', '4.0000', '7.0000']);
    // range-д хөдөлгөөнгүй → closing = opening
    const e = (await C.get(`/inventory/reports/item-card?itemId=${X}&from=2026-03-01&to=2026-03-31`).expect(200)).body;
    expect(e.rows).toEqual([]);
    expect([e.openingQuantity, e.closingQuantity, e.closingAmount]).toEqual(['9.0000', '9.0000', '96.00']);
    await C.get('/inventory/reports/item-card?itemId=00000000-0000-4000-8000-000000000000&from=2026-01-01&to=2026-01-31').expect(404);
  });

  it('validates query and allows any member to read', async () => {
    await C.get('/inventory/reports/balance').expect(400);
    await client(ctx, companyId, 'viewer').get('/inventory/reports/balance?date=2026-02-15').expect(200);
  });
});
