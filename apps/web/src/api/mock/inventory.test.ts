import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, InventoryDocumentInput, Item } from '@sanhuu/shared';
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
  return err as ApiRequestError;
};

describe('mock inventory API', () => {
  let api: ApiClient;
  let accounts: Account[];
  let whId: string;
  let items: Item[];
  const acc = (code: string) => accounts.find((a) => a.code === code)!.id;
  const item = (code: string) => items.find((i) => i.code === code)!;
  const doc = (p: Partial<InventoryDocumentInput> & Pick<InventoryDocumentInput, 'type' | 'lines'>): InventoryDocumentInput => ({
    date: '2026-12-02',
    warehouseId: whId,
    toWarehouseId: null,
    partnerId: null,
    counterAccountId: null,
    description: '',
    ...p,
  });
  const line = (itemId: string, quantity: string, unitCost: string | null = null, countedQuantity: string | null = null) => ({
    itemId,
    quantity,
    unitCost,
    countedQuantity,
    description: null,
  });

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
    accounts = await api.listAccounts();
    whId = (await api.listWarehouses())[0].id;
    items = (await api.listItems({ pageSize: 100 })).items;
  });

  it('seeds settings, warehouses and items with weighted-average costs', async () => {
    const s = await api.getInventorySettings();
    expect(s.costingMethod).toBe('weighted_average');
    expect(s.hasMovements).toBe(true);
    // дэвтэр: 100@1800 + 50@2000 = 280000 за 150; 30 зарлага = 30 × 1866.666667 = 56000.00; үлдэгдэл 120
    expect(item('БР-001').quantityOnHand).toBe('120');
    const bal = await api.getStockBalance({ date: '2026-12-03' });
    const row = bal.rows.find((r) => r.itemCode === 'БР-001')!;
    expect(row.amount).toBe('224000.00');
    expect(row.averageCost).toBe('1866.666667');
  });

  it('rejects negative stock with 409 and changes nothing', async () => {
    const d = await api.createInventoryDocument(doc({ type: 'issue', counterAccountId: acc('7001'), lines: [line(item('БР-001').id, '9999')] }));
    await expectApiError(api.postInventoryDocument(d.id), 409);
    expect((await api.getItem(item('БР-001').id)).quantityOnHand).toBe('120');
  });

  it('issue posts a balanced journal entry at average cost and cancel restores stock', async () => {
    const d = await api.createInventoryDocument(doc({ type: 'issue', counterAccountId: acc('7001'), lines: [line(item('БР-001').id, '120')] }));
    const posted = await api.postInventoryDocument(d.id);
    expect(posted.number).toMatch(/^ЗР-2026-\d{5}$/);
    expect(posted.lines[0].amount).toBe('224000.00'); // бүх үлдэгдэл → үлдэгдлийн дүн яг
    const entry = await api.getJournalEntry(posted.journalEntryId!);
    expect(entry.source).toBe('inventory');
    expect(entry.totalDebit).toBe('224000.00');

    const cancelled = await api.cancelInventoryDocument(d.id, { date: '2026-12-03', reason: '' });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.reversalEntryId).toBeTruthy();
    expect((await api.getItem(item('БР-001').id)).quantityOnHand).toBe('120');
  });

  it('cannot cancel a document with later movements; back-dated posting is rejected', async () => {
    const first = await api.createInventoryDocument(doc({ type: 'receipt', counterAccountId: acc('3101'), lines: [line(item('БР-002').id, '10', '400')] }));
    await api.postInventoryDocument(first.id);
    const second = await api.createInventoryDocument(doc({ type: 'issue', date: '2026-12-02', counterAccountId: acc('7001'), lines: [line(item('БР-002').id, '5')] }));
    await api.postInventoryDocument(second.id);
    await expectApiError(api.cancelInventoryDocument(first.id, { date: '2026-12-03', reason: '' }), 409);
    const old = await api.createInventoryDocument(doc({ type: 'receipt', date: '2026-11-01', counterAccountId: acc('3101'), lines: [line(item('БР-002').id, '1', '400')] }));
    await expectApiError(api.postInventoryDocument(old.id), 409);
    // сүүлийнхийг эхэлж цуцалбал дараа нь эхнийг цуцлах боломжтой
    await api.cancelInventoryDocument(second.id, { date: '2026-12-03', reason: '' });
    await api.cancelInventoryDocument(first.id, { date: '2026-12-03', reason: '' });
  });

  it('transfer moves stock at cost without a journal entry; adjustment books shortage', async () => {
    const wh2 = (await api.listWarehouses()).find((w) => w.code === '02')!.id;
    const t = await api.postInventoryDocument((await api.createInventoryDocument(doc({ type: 'transfer', toWarehouseId: wh2, lines: [line(item('МТ-001').id, '100')] }))).id);
    expect(t.journalEntryId).toBeNull();
    expect(t.lines[0].unitCost).toBe('420.000000');
    const a = await api.postInventoryDocument(
      (await api.createInventoryDocument(doc({ type: 'adjustment', lines: [line(item('МТ-001').id, '0', null, '890')] }))).id,
    );
    // үндсэн агуулахад 900 байсан → 890 тоолсон: −10 × 420 = 4200.00
    expect(a.lines[0].systemQuantity).toBe('900');
    expect(a.lines[0].quantity).toBe('-10');
    expect(a.lines[0].amount).toBe('-4200.00');
    const entry = await api.getJournalEntry(a.journalEntryId!);
    expect(entry.totalDebit).toBe('4200.00');
  });

  it('reports: summary and item card agree; costing method locked after movements; unit change locked', async () => {
    const sum = await api.getStockSummary({ from: '2026-11-01', to: '2026-12-03' });
    const r = sum.rows.find((x) => x.itemCode === 'БР-001')!;
    expect(r.openingQuantity).toBe('0');
    expect(r.inQuantity).toBe('150');
    expect(r.outQuantity).toBe('30');
    expect(r.closingQuantity).toBe('120');
    const card = await api.getItemCard({ itemId: item('БР-001').id, from: '2026-11-01', to: '2026-12-03' });
    expect(card.closingQuantity).toBe('120');
    expect(card.closingAmount).toBe(r.closingAmount);
    expect(card.rows.map((x) => x.amount)).toEqual(['180000.00', '100000.00', '-56000.00']);

    const s = await api.getInventorySettings();
    await expectApiError(
      api.updateInventorySettings({
        costingMethod: 'fifo',
        inventoryAccountId: s.inventoryAccount!.id,
        cogsAccountId: s.cogsAccount!.id,
        shortageAccountId: s.shortageAccount!.id,
        surplusAccountId: s.surplusAccount!.id,
        defaultWarehouseId: s.defaultWarehouseId,
      }),
      409,
    );
    const it = item('БР-001');
    await expectApiError(
      api.updateItem(it.id, { code: it.code, name: it.name, type: it.type, unit: 'кг', barcode: null, inventoryAccountId: null, salesPrice: null, isActive: true }),
      409,
    );
  });

  it('opening balances: no journal, 409 on prior movements, reconciliation, cancel', async () => {
    const wh2 = (await api.listWarehouses()).find((w) => w.code === '02')!.id;
    const it1 = item('БР-001').id;
    const input = { warehouseId: wh2, date: '2026-01-01', description: 'Эхний үлдэгдэл', lines: [{ itemId: it1, quantity: '10.5', unitCost: '100.333333' }] };
    const d = await api.createInventoryOpening(input);
    expect(d).toMatchObject({ isOpening: true, status: 'posted', journalEntryId: null, totalAmount: '1053.50' });
    expect(d.number).toMatch(/^ОР-2026-[0-9]{5}$/);
    const ov = await api.getInventoryOpening();
    expect(ov.documents.map((x) => x.id)).toEqual([d.id]);
    const total = ov.reconciliation.reduce((a, r) => a + Number(r.stockAmount), 0);
    expect(total).toBeCloseTo(1053.5);
    for (const r of ov.reconciliation) expect(r.difference).toBe((Number(r.stockAmount) - Number(r.ledgerAmount)).toFixed(2));
    await expectApiError(api.createInventoryOpening(input), 409);
    await expectApiError(api.createInventoryOpening({ ...input, warehouseId: whId }), 409);
    await expectApiError(api.createInventoryOpening({ ...input, lines: [...input.lines, ...input.lines] }), 400);
    await api.cancelInventoryDocument(d.id, { date: '2026-12-02', reason: '' });
    expect((await api.getInventoryOpening()).reconciliation.reduce((a, r) => a + Number(r.stockAmount), 0)).toBe(0);
  });
});
