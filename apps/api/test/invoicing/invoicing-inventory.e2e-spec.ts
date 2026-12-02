import { sql } from 'drizzle-orm';
import { insertItem, insertWarehouse } from '../inventory/inventory-test-app';
import { accountIds, type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createInvoicingTestApp, createPartyPartner, destroyInvoicingTestApp, setCompanyVatPayer } from './invoicing-test-app';

jest.setTimeout(90_000);

interface EntryDto {
  id: string;
  source: string;
  description: string;
  lines: { accountCode: string; debit: string; credit: string }[];
}

/** Iteration 7b: нэхэмжлэх ↔ бараа материал (журнал ба нөөц үргэлж таарна) */
describe('Invoicing ↔ Inventory link (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string; // НӨАТ төлөгч
  let companyB: string; // НӨАТ төлөгч биш
  let A: Client;
  let B: Client;
  let a: (code: string) => string;
  let b: (code: string) => string;
  let customer: string;
  let supplier: string;
  let customerB: string;
  let supplierB: string;
  let whA: string;
  let whB: string;
  let itemA: string;
  let itemA2: string;
  let itemB: string;

  const stock = async (companyId: string, itemId: string, whId: string) => {
    const r = await ctx.db.withTenant(companyId, (tx) =>
      tx.execute<{ quantity: string; amount: string }>(
        sql`select quantity, amount from inventory.stock_balances where company_id = ${companyId} and item_id = ${itemId} and warehouse_id = ${whId}`,
      ),
    );
    return r.rows[0] ? { quantity: Number(r.rows[0].quantity), amount: Number(r.rows[0].amount) } : { quantity: 0, amount: 0 };
  };
  const movementCount = async (companyId: string, itemId: string) => {
    const r = await ctx.db.withTenant(companyId, (tx) =>
      tx.execute<{ n: string }>(sql`select count(*)::text as n from inventory.movements where company_id = ${companyId} and item_id = ${itemId}`),
    );
    return Number(r.rows[0].n);
  };
  const entry = async (api: Client, id: string): Promise<EntryDto> => (await api.get(`/ledger/journal-entries/${id}`).expect(200)).body;
  const dc = (e: EntryDto) => e.lines.map((l) => [l.accountCode, l.debit, l.credit]);

  const mk = (api: Client, kind: 'sales' | 'purchase', body: object) => api.post(`/invoicing/${kind}-invoices`, body);
  const create = async (api: Client, kind: 'sales' | 'purchase', body: object) => (await mk(api, kind, body).expect(201)).body;
  const post = (api: Client, kind: 'sales' | 'purchase', id: string) => api.post(`/invoicing/${kind}-invoices/${id}/post`);
  const cancel = (api: Client, kind: 'sales' | 'purchase', id: string, date: string) =>
    api.post(`/invoicing/${kind}-invoices/${id}/cancel`, { date });
  const invDoc = async (api: Client, id: string) => (await api.get(`/inventory/documents/${id}`).expect(200)).body;

  beforeAll(async () => {
    ctx = await createInvoicingTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Б ХХК' });
    await setCompanyVatPayer(ctx, companyA, true);
    A = client(ctx, companyA);
    B = client(ctx, companyB);
    a = await accountIds(A);
    b = await accountIds(B);
    customer = await createPartyPartner(ctx, companyA, { name: 'Алтан ХХК' });
    supplier = await createPartyPartner(ctx, companyA, { name: 'Сэлэнгэ ХХК', customer: false, supplier: true });
    customerB = await createPartyPartner(ctx, companyB, { name: 'Б худалдан авагч' });
    supplierB = await createPartyPartner(ctx, companyB, { name: 'Б нийлүүлэгч', customer: false, supplier: true });
    whA = await insertWarehouse(ctx, companyA, 'W1');
    whB = await insertWarehouse(ctx, companyB, 'W1');
    itemA = await insertItem(ctx, companyA, { code: 'ИТ-1' });
    itemA2 = await insertItem(ctx, companyA, { code: 'ИТ-2' });
    itemB = await insertItem(ctx, companyB, { code: 'ИТ-Б' });
  });

  afterAll(async () => {
    if (ctx) {
      for (const id of ctx.companies) {
        await ctx.db.withTenant(id, async (tx) => {
          await tx.execute(sql`delete from invoicing.payment_allocations where company_id = ${id}`);
          await tx.execute(sql`delete from invoicing.invoices where company_id = ${id}`);
          for (const t of ['layer_consumptions', 'cost_layers', 'movements', 'stock_balances', 'document_lines', 'documents', 'document_sequences', 'settings', 'items', 'warehouses']) {
            await tx.execute(sql.raw(`delete from inventory.${t} where company_id = '${id}'`));
          }
        });
      }
    }
    await destroyInvoicingTestApp(ctx);
  });

  const itemLine = (accountCode: string, itemId: string | null, quantity: string, unitPrice: string, vat = 'standard') => ({
    description: 'Бараа',
    accountId: a(accountCode),
    itemId,
    quantity,
    unitPrice,
    vatTreatment: vat,
  });

  let purchase1: { id: string; journalEntryId: string };

  it('purchase with item line: Дт 1504 by net, receipt doc linked, stock = qty, amount = net', async () => {
    const d = await create(A, 'purchase', {
      partnerId: supplier,
      date: '2026-03-01',
      warehouseId: whA,
      lines: [itemLine('7303', itemA, '10', '100.00')], // оролтын accountId (7303) үл тооно
    });
    expect(d.lines[0].item).toMatchObject({ code: 'ИТ-1' });
    expect(d.warehouse).toMatchObject({ id: whA });
    expect(d.inventoryDocument).toBeNull();
    const p = (await post(A, 'purchase', d.id).expect(200)).body;
    purchase1 = p;
    const e = await entry(A, p.journalEntryId);
    expect(dc(e)).toEqual([
      ['1504', '1000.00', '0.00'],
      ['1301', '100.00', '0.00'],
      ['3101', '0.00', '1100.00'],
    ]);
    expect(p.inventoryDocument).toMatchObject({ status: 'posted' });
    const doc = await invDoc(A, p.inventoryDocument.id);
    expect(doc).toMatchObject({ type: 'receipt', status: 'posted', journalEntryId: null, counterAccount: null, date: '2026-03-01' });
    expect(doc.sourceInvoice).toMatchObject({ id: p.id, kind: 'purchase', number: p.number });
    expect(doc.lines[0]).toMatchObject({ quantity: '10.0000', amount: '1000.00', unitCost: '100.000000' });
    expect(await stock(companyA, itemA, whA)).toEqual({ quantity: 10, amount: 1000 });
  });

  it('non-VAT-deductible purchase: stock amount includes VAT', async () => {
    const d = await create(B, 'purchase', {
      partnerId: supplierB,
      date: '2026-03-01',
      warehouseId: whB,
      lines: [{ description: 'Бараа', accountId: b('7303'), itemId: itemB, quantity: '4', unitPrice: '50.00', vatTreatment: 'standard' }],
    });
    const p = (await post(B, 'purchase', d.id).expect(200)).body;
    const e = await entry(B, p.journalEntryId);
    expect(dc(e)).toEqual([
      ['1504', '220.00', '0.00'],
      ['3101', '0.00', '220.00'],
    ]);
    expect(await stock(companyB, itemB, whB)).toEqual({ quantity: 4, amount: 220 });
    expect((await invDoc(B, p.inventoryDocument.id)).lines[0]).toMatchObject({ amount: '220.00', unitCost: '55.000000' });
  });

  let sale1: { id: string; journalEntryId: string; number: string; inventoryDocument: { id: string } };

  it('sales with item: issue doc + COGS entry at weighted-average cost; stock decreases', async () => {
    const d = await create(A, 'sales', {
      partnerId: customer,
      date: '2026-03-02',
      warehouseId: whA,
      lines: [itemLine('6101', itemA, '4', '150.00')],
    });
    sale1 = (await post(A, 'sales', d.id).expect(200)).body;
    const doc = await invDoc(A, sale1.inventoryDocument.id);
    expect(doc).toMatchObject({ type: 'issue', status: 'posted', counterAccount: { code: '7101' } });
    expect(doc.sourceInvoice).toMatchObject({ id: sale1.id, kind: 'sales' });
    expect(doc.lines[0]).toMatchObject({ quantity: '4.0000', amount: '400.00', unitCost: '100.000000' });
    const cogs = await entry(A, doc.journalEntryId);
    expect(cogs.source).toBe('inventory');
    expect(cogs.description).toContain(sale1.number);
    expect(dc(cogs)).toEqual([
      ['7101', '400.00', '0.00'],
      ['1504', '0.00', '400.00'],
    ]);
    expect(await stock(companyA, itemA, whA)).toEqual({ quantity: 6, amount: 600 });
  });

  it('inventory endpoints refuse to edit / delete / post / cancel invoice-sourced documents', async () => {
    const id = sale1.inventoryDocument.id;
    const body = {
      type: 'issue',
      date: '2026-03-02',
      warehouseId: whA,
      partnerId: null,
      counterAccountId: a('7101'),
      description: 'x',
      lines: [{ itemId: itemA, quantity: '1' }],
    };
    await A.put(`/inventory/documents/${id}`, body).expect(409);
    await A.del(`/inventory/documents/${id}`).expect(409);
    await A.post(`/inventory/documents/${id}/post`).expect(409);
    await A.post(`/inventory/documents/${id}/cancel`, { date: '2026-03-03' }).expect(409);
    const list = (await A.get('/inventory/documents?type=issue').expect(200)).body;
    expect(list.items.find((x: { id: string }) => x.id === id).sourceInvoice).toMatchObject({ id: sale1.id });
  });

  it('sales with insufficient stock: 409, invoice stays draft, nothing posted', async () => {
    const before = await movementCount(companyA, itemA);
    const d = await create(A, 'sales', {
      partnerId: customer,
      date: '2026-03-03',
      warehouseId: whA,
      lines: [itemLine('6101', itemA, '100', '150.00')],
    });
    await post(A, 'sales', d.id).expect(409);
    const got = (await A.get(`/invoicing/sales-invoices/${d.id}`).expect(200)).body;
    expect(got).toMatchObject({ status: 'draft', number: null, journalEntryId: null, inventoryDocument: null });
    expect(await movementCount(companyA, itemA)).toBe(before);
    expect(await stock(companyA, itemA, whA)).toEqual({ quantity: 6, amount: 600 });
  });

  it('cancel purchase while a later sale consumed stock: 409 and nothing changes', async () => {
    await cancel(A, 'purchase', (await A.get('/invoicing/purchase-invoices').expect(200)).body.items[0].id, '2026-03-05').expect(409);
    const p = (await A.get(`/invoicing/purchase-invoices/${(await A.get('/invoicing/purchase-invoices').expect(200)).body.items[0].id}`).expect(200)).body;
    expect(p.status).toBe('posted');
    expect(p.inventoryDocument.status).toBe('posted');
    expect(await stock(companyA, itemA, whA)).toEqual({ quantity: 6, amount: 600 });
  });

  it('cancel sales invoice: stock restored, COGS reversed; then purchase can be cancelled', async () => {
    const c = (await cancel(A, 'sales', sale1.id, '2026-03-04').expect(200)).body;
    expect(c.status).toBe('cancelled');
    expect(c.inventoryDocument.status).toBe('cancelled');
    expect(await stock(companyA, itemA, whA)).toEqual({ quantity: 10, amount: 1000 });
    const doc = await invDoc(A, sale1.inventoryDocument.id);
    const rev = await entry(A, doc.reversalEntryId);
    expect(dc(rev)).toEqual([
      ['7101', '0.00', '400.00'],
      ['1504', '400.00', '0.00'],
    ]);
    const pc = (await cancel(A, 'purchase', purchase1.id, '2026-03-05').expect(200)).body;
    expect(pc.inventoryDocument.status).toBe('cancelled');
    expect(await stock(companyA, itemA, whA)).toEqual({ quantity: 0, amount: 0 });
  });

  it('mixed invoice (item + service line) works', async () => {
    const d = await create(A, 'purchase', {
      partnerId: supplier,
      date: '2026-04-01',
      warehouseId: whA,
      lines: [itemLine('7303', itemA2, '2', '500.00', 'none'), { ...itemLine('7303', null, '1', '300.00', 'none'), description: 'Үйлчилгээ' }],
    });
    const p = (await post(A, 'purchase', d.id).expect(200)).body;
    expect(dc(await entry(A, p.journalEntryId))).toEqual([
      ['1504', '1000.00', '0.00'],
      ['7303', '300.00', '0.00'],
      ['3101', '0.00', '1300.00'],
    ]);
    const doc = await invDoc(A, p.inventoryDocument.id);
    expect(doc.lines).toHaveLength(1);
    expect(await stock(companyA, itemA2, whA)).toEqual({ quantity: 2, amount: 1000 });
    expect(p.lines.map((l: { item: unknown }) => l.item)).toEqual([expect.objectContaining({ code: 'ИТ-2' }), null]);
  });

  it('validation: item line without warehouse -> 400; inactive / unknown item or warehouse -> 400', async () => {
    await mk(A, 'sales', { partnerId: customer, date: '2026-03-02', lines: [itemLine('6101', itemA, '1', '10.00')] }).expect(400);
    await mk(A, 'sales', {
      partnerId: customer,
      date: '2026-03-02',
      warehouseId: whA,
      lines: [itemLine('6101', '00000000-0000-4000-8000-000000000000', '1', '10.00')],
    }).expect(400);
    await mk(A, 'sales', { partnerId: customer, date: '2026-03-02', warehouseId: whB, lines: [itemLine('6101', itemA, '1', '10.00')] }).expect(400);
    await ctx.db.withTenant(companyA, (tx) =>
      tx.execute(sql`update inventory.items set is_active = false where company_id = ${companyA} and id = ${itemA}`),
    );
    await mk(A, 'sales', { partnerId: customer, date: '2026-03-02', warehouseId: whA, lines: [itemLine('6101', itemA, '1', '10.00')] }).expect(400);
  });
});
