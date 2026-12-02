import { sql } from 'drizzle-orm';
import { type AccountDto, accountIds, type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createInventoryTestApp, destroyInventoryTestApp, insertItem } from './inventory-test-app';

jest.setTimeout(60_000);

describe('Inventory master data: settings, warehouses, items (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyId: string;
  let C: Client;
  let acc: (code: string) => string;

  beforeAll(async () => {
    ctx = await createInventoryTestApp();
    companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    C = client(ctx, companyId);
    acc = await accountIds(C);
  });
  afterAll(() => destroyInventoryTestApp(ctx));

  const settingsBody = (over: Record<string, unknown> = {}) => ({
    costingMethod: 'weighted_average',
    inventoryAccountId: acc('1504'),
    cogsAccountId: acc('7101'),
    shortageAccountId: acc('8209'),
    surplusAccountId: acc('6209'),
    defaultWarehouseId: null,
    ...over,
  });

  describe('settings', () => {
    it('GET creates defaults with the main warehouse', async () => {
      const r = await C.get('/inventory/settings').expect(200);
      expect(r.body.costingMethod).toBe('weighted_average');
      expect(r.body.hasMovements).toBe(false);
      expect(r.body.inventoryAccount.code).toBe('1504');
      expect(r.body.cogsAccount.code).toBe('7101');
      expect(r.body.shortageAccount.code).toBe('8209');
      expect(r.body.surplusAccount.code).toBe('6209');
      expect(r.body.defaultWarehouseId).toBeTruthy();
      const w = await C.get('/inventory/warehouses').expect(200);
      expect(w.body).toHaveLength(1);
      expect(w.body[0]).toMatchObject({ code: '01', name: 'Үндсэн агуулах', isActive: true });
      expect(w.body[0].id).toBe(r.body.defaultWarehouseId);
    });

    it('PUT validates accounts and default warehouse', async () => {
      const all = (await C.get('/ledger/accounts').expect(200)).body as AccountDto[];
      const group = all.find((a) => a.isGroup && a.type === 'asset')!;
      // буруу төрөл: cogs-д asset данс
      await C.put('/inventory/settings', settingsBody({ cogsAccountId: acc('1504') })).expect(400);
      // surplus-д expense данс
      await C.put('/inventory/settings', settingsBody({ surplusAccountId: acc('7101') })).expect(400);
      // бүлэг данс
      await C.put('/inventory/settings', settingsBody({ inventoryAccountId: group.id })).expect(400);
      // өөр компанийн / байхгүй данс
      await C.put('/inventory/settings', settingsBody({ inventoryAccountId: '00000000-0000-4000-8000-000000000000' })).expect(400);
      // байхгүй агуулах
      await C.put('/inventory/settings', settingsBody({ defaultWarehouseId: '00000000-0000-4000-8000-000000000000' })).expect(400);
      // идэвхгүй агуулах
      const wh = (await C.post('/inventory/warehouses', { code: 'X1', name: 'Идэвхгүй', isActive: false }).expect(201)).body;
      await C.put('/inventory/settings', settingsBody({ defaultWarehouseId: wh.id })).expect(400);
      // амжилттай
      const ok = await C.put('/inventory/settings', settingsBody({ costingMethod: 'fifo' })).expect(200);
      expect(ok.body.costingMethod).toBe('fifo');
    });

    it('rejects PUT for accountant role', async () => {
      await client(ctx, companyId, 'accountant').put('/inventory/settings', settingsBody()).expect(403);
      await client(ctx, companyId, 'viewer').get('/inventory/settings').expect(200);
    });
  });

  describe('warehouses', () => {
    it('create, duplicate code 409, update, include inactive, roles', async () => {
      const w = (await C.post('/inventory/warehouses', { code: 'A1', name: 'Агуулах A1' }).expect(201)).body;
      expect(w).toMatchObject({ code: 'A1', isActive: true });
      await C.post('/inventory/warehouses', { code: 'A1', name: 'Давхар' }).expect(409);
      await C.put(`/inventory/warehouses/${w.id}`, { code: 'A1', name: 'Шинэ нэр', isActive: true }).expect(200);
      await client(ctx, companyId, 'viewer').post('/inventory/warehouses', { code: 'A9', name: 'x' }).expect(403);

      await C.put(`/inventory/warehouses/${w.id}`, { code: 'A1', name: 'Шинэ нэр', isActive: false }).expect(200);
      const active = (await C.get('/inventory/warehouses').expect(200)).body as { code: string }[];
      expect(active.map((x) => x.code)).not.toContain('A1');
      const all = (await C.get('/inventory/warehouses?includeInactive=true').expect(200)).body as { code: string }[];
      expect(all.map((x) => x.code)).toContain('A1');
    });

    it('cannot deactivate default warehouse or one with stock', async () => {
      const def = (await C.get('/inventory/warehouses').expect(200)).body.find((x: { code: string }) => x.code === '01');
      await C.put('/inventory/settings', settingsBody({ defaultWarehouseId: def.id })).expect(200);
      await C.put(`/inventory/warehouses/${def.id}`, { code: '01', name: 'Үндсэн агуулах', isActive: false }).expect(409);

      const w = (await C.post('/inventory/warehouses', { code: 'S1', name: 'Үлдэгдэлтэй' }).expect(201)).body;
      const itemId = await insertItem(ctx, companyId, { code: 'WH-ITEM' });
      await ctx.db.withTenant(companyId, (tx) =>
        tx.execute(
          sql`insert into inventory.stock_balances (company_id, item_id, warehouse_id, quantity, amount) values (${companyId}, ${itemId}, ${w.id}, 5, 50)`,
        ),
      );
      await C.put(`/inventory/warehouses/${w.id}`, { code: 'S1', name: 'Үлдэгдэлтэй', isActive: false }).expect(409);
    });
  });

  describe('items', () => {
    it('create, defaults, duplicate 409, validation, search/filter/pagination', async () => {
      const a = (await C.post('/inventory/items', { code: 'A-001', name: 'Гурил', unit: 'кг', barcode: '123', salesPrice: '2500.00' }).expect(201)).body;
      expect(a).toMatchObject({ code: 'A-001', type: 'goods', quantityOnHand: '0.0000', hasMovements: false, isActive: true, inventoryAccount: null });
      await C.post('/inventory/items', { code: 'A-001', name: 'Давхар', unit: 'ш' }).expect(409);
      await C.post('/inventory/items', { code: 'B_%1', name: 'Тусгай тэмдэгт', unit: 'ш', type: 'material' }).expect(201);
      await C.post('/inventory/items', { code: 'C-003', name: 'Идэвхгүй', unit: 'ш', isActive: false }).expect(201);
      await client(ctx, companyId, 'viewer').post('/inventory/items', { code: 'Z', name: 'z', unit: 'ш' }).expect(403);

      const q = async (qs: string) => (await C.get(`/inventory/items?${qs}`).expect(200)).body as { items: { code: string }[]; total: number };
      expect((await q('search=гурил')).items.map((i) => i.code)).toEqual(['A-001']);
      expect((await q('search=123')).items.map((i) => i.code)).toEqual(['A-001']);
      expect((await q('search=%25')).items.map((i) => i.code)).toEqual(['B_%1']); // % литерал
      expect((await q('search=_')).items.map((i) => i.code)).toEqual(['B_%1']); // _ литерал
      expect((await q('type=material')).total).toBe(1);
      expect((await q('isActive=false')).items.map((i) => i.code)).toEqual(['C-003']);
      const p = await q('pageSize=1&page=2');
      expect(p.total).toBeGreaterThanOrEqual(3);
      expect(p.items).toHaveLength(1);
    });

    it('item inventory account must be an active non-group asset account', async () => {
      const all = (await C.get('/ledger/accounts').expect(200)).body as AccountDto[];
      const group = all.find((a) => a.isGroup && a.type === 'asset')!;
      await C.post('/inventory/items', { code: 'AC-1', name: 'x', unit: 'ш', inventoryAccountId: group.id }).expect(400);
      await C.post('/inventory/items', { code: 'AC-2', name: 'x', unit: 'ш', inventoryAccountId: acc('7101') }).expect(400);
      const ok = await C.post('/inventory/items', { code: 'AC-3', name: 'x', unit: 'ш', inventoryAccountId: acc('1504') }).expect(201);
      expect(ok.body.inventoryAccount.code).toBe('1504');
    });

    it('unit change blocked once the item has movements; quantityOnHand sums balances', async () => {
      const it = (await C.post('/inventory/items', { code: 'U-1', name: 'Нэгж', unit: 'ш' }).expect(201)).body;
      const body = { code: 'U-1', name: 'Нэгж', unit: 'кг' };
      await C.put(`/inventory/items/${it.id}`, body).expect(200); // хөдөлгөөнгүй — болно
      const wh = (await C.get('/inventory/warehouses').expect(200)).body[0].id as string;
      await ctx.db.withTenant(companyId, async (tx) => {
        const d = await tx.execute<{ id: string }>(
          sql`insert into inventory.documents (company_id, type, number, date, status, warehouse_id, created_by) values (${companyId}, 'receipt', 'ОР-2026-99999', '2026-01-10', 'posted', ${wh}, ${ctx.userId}) returning id`,
        );
        const l = await tx.execute<{ id: string }>(
          sql`insert into inventory.document_lines (company_id, document_id, line_no, item_id, quantity, unit_cost, amount) values (${companyId}, ${d.rows[0].id}, 1, ${it.id}, 4, 10, 40) returning id`,
        );
        await tx.execute(
          sql`insert into inventory.movements (company_id, item_id, warehouse_id, document_id, document_line_id, date, quantity, unit_cost, amount, balance_quantity, balance_amount) values (${companyId}, ${it.id}, ${wh}, ${d.rows[0].id}, ${l.rows[0].id}, '2026-01-10', 4, 10, 40, 4, 40)`,
        );
        await tx.execute(sql`insert into inventory.stock_balances (company_id, item_id, warehouse_id, quantity, amount) values (${companyId}, ${it.id}, ${wh}, 4, 40)`);
      });
      await C.put(`/inventory/items/${it.id}`, { ...body, unit: 'л' }).expect(409);
      const ok = await C.put(`/inventory/items/${it.id}`, { ...body, name: 'Нэгж 2' }).expect(200);
      expect(ok.body).toMatchObject({ hasMovements: true, quantityOnHand: '4.0000', name: 'Нэгж 2' });
      const g = await C.get(`/inventory/items/${it.id}`).expect(200);
      expect(g.body.quantityOnHand).toBe('4.0000');
      await C.get('/inventory/items/00000000-0000-4000-8000-000000000000').expect(404);

      // хөдөлгөөн гарсны дараа costingMethod хориотой
      const s = await C.get('/inventory/settings').expect(200);
      expect(s.body.hasMovements).toBe(true);
      await C.put('/inventory/settings', {
        costingMethod: 'fifo',
        inventoryAccountId: acc('1504'),
        cogsAccountId: acc('7101'),
        shortageAccountId: acc('8209'),
        surplusAccountId: acc('6209'),
        defaultWarehouseId: s.body.defaultWarehouseId,
      }).expect(409);
      // арга өөрчлөхгүй бол зөвшөөрнө
      await C.put('/inventory/settings', {
        costingMethod: s.body.costingMethod,
        inventoryAccountId: acc('1504'),
        cogsAccountId: acc('7101'),
        shortageAccountId: acc('8209'),
        surplusAccountId: acc('6209'),
        defaultWarehouseId: s.body.defaultWarehouseId,
      }).expect(200);
    });
  });
});
