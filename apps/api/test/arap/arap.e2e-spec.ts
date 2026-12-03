import { accountIds, type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createInvoicingTestApp, createPartyPartner, destroyInvoicingTestApp } from '../invoicing/invoicing-test-app';

jest.setTimeout(90_000);

interface Item {
  lineId: string;
  entryId: string;
  description: string | null;
  document: { type: string; id: string | null; number: string | null } | null;
  partnerId: string;
  accountCode: string;
  direction: 'debit' | 'credit';
  amount: string;
  settled: string;
  remaining: string;
  status: string;
  overdue: boolean;
  daysOverdue: number;
}
interface Page {
  items: Item[];
  total: number;
  totals: { increase: string; increaseRemaining: string; decrease: string; decreaseRemaining: string; outstanding: string; overdue: string };
}

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date());
const P2_DUE_PAST = TODAY > '2026-12-31';

describe('ARAP: open-item settlement (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let companyB: string;
  let A: Client;
  let B: Client;
  let a: (code: string) => string;
  let P1: string;
  let P2: string;
  let invoiceId: string;
  let invoiceNumber: string;

  const items = async (qs = ''): Promise<Page> => (await A.get(`/arap/items?side=receivable&status=all&pageSize=200${qs}`).expect(200)).body;
  const byDesc = async (desc: string): Promise<Item> => {
    const p = await items();
    const it = p.items.find((i) => i.description === desc);
    if (!it) throw new Error(`no item ${desc}`);
    return it;
  };
  const fresh = async (lineId: string): Promise<Item> => (await A.get(`/arap/items/${lineId}`).expect(200)).body;
  const settle = (debitLineId: string, creditLineId: string, amount: string) =>
    A.post('/arap/settlements', { debitLineId, creditLineId, amount });
  const manualEntry = async (date: string, desc: string, debitCode: string, creditCode: string, amount: string, partnerId: string | null, partnerOn: 'debit' | 'credit') => {
    const e = (
      await A.post('/ledger/journal-entries', {
        date,
        description: desc,
        lines: [
          { accountId: a(debitCode), debit: amount, credit: '0', partnerId: partnerOn === 'debit' ? partnerId : null },
          { accountId: a(creditCode), debit: '0', credit: amount, partnerId: partnerOn === 'credit' ? partnerId : null },
        ],
      }).expect(201)
    ).body;
    await A.post(`/ledger/journal-entries/${e.id}/post`).expect(200);
    return e.id as string;
  };
  const receipt = async (cashId: string, partnerId: string, amount: string, date: string) => {
    const d = (
      await A.post('/treasury/documents', {
        type: 'receipt',
        cashBankAccountId: cashId,
        date,
        counterAccountId: a('1201'),
        partnerId,
        amount,
        description: 'Орлого',
      }).expect(201)
    ).body;
    return (await A.post(`/treasury/documents/${d.id}/post`).expect(200)).body as { id: string; number: string };
  };

  beforeAll(async () => {
    ctx = await createInvoicingTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Б ХХК' });
    A = client(ctx, companyA);
    B = client(ctx, companyB);
    a = await accountIds(A);
    P1 = await createPartyPartner(ctx, companyA, { name: 'Алтан ХХК' });
    P2 = await createPartyPartner(ctx, companyA, { name: 'Бат ХХК' });

    await manualEntry('2026-01-05', 'E1 эхний үлдэгдэл', '1201', '1101', '1000.00', P1, 'debit');
    await manualEntry('2026-02-05', 'E2 гар бичилт', '1201', '1101', '500.00', P1, 'debit');
    await manualEntry('2026-03-25', 'E3 урьдчилгаа', '1101', '3503', '100.00', P1, 'credit');
    await manualEntry('2026-12-31', 'E4 Бат', '1201', '1101', '300.00', P2, 'debit');
    await manualEntry('2026-05-05', 'E5 хөрөнгө, харилцагчгүй', '1201', '1101', '50.00', null, 'debit');
    const inv = (
      await A.post('/invoicing/sales-invoices', {
        partnerId: P1,
        date: '2026-03-10',
        dueDate: '2026-04-10',
        lines: [{ description: 'Мөр', accountId: a('6101'), quantity: '1', unitPrice: '800.00', vatTreatment: 'none' }],
      }).expect(201)
    ).body;
    const posted = (await A.post(`/invoicing/sales-invoices/${inv.id}/post`).expect(200)).body;
    invoiceId = posted.id;
    invoiceNumber = posted.number;
    const cash = ((await A.get('/treasury/accounts').expect(200)).body as { id: string; kind: string }[]).find((x) => x.kind === 'cash')!;
    await receipt(cash.id, P1, '1200.00', '2026-03-20');
    await receipt(cash.id, P1, '500.00', '2026-04-01');
  });

  afterAll(() => destroyInvoicingTestApp(ctx));

  it('seeds partnerLedger flags on the standard chart', async () => {
    const accs = (await A.get('/ledger/accounts').expect(200)).body as { code: string; partnerLedger: string | null }[];
    const flag = (c: string) => accs.find((x) => x.code === c)!.partnerLedger;
    expect([flag('1201'), flag('3503'), flag('3101'), flag('1603'), flag('1101')]).toEqual(['receivable', 'receivable', 'payable', 'payable', null]);
  });

  it('lists all sources with document mapping, totals and filters', async () => {
    const p = await items();
    // E1, E2, E3, E4, invoice, RC1, RC2 (E5 харилцагчгүй тул орохгүй)
    expect(p.total).toBe(7);
    // ▲ 2600 (авлага үүссэн), ▼ 1800 (төлбөр) → цэвэр 800
    expect(p.totals).toMatchObject({ increase: '2600.00', increaseRemaining: '2600.00', decrease: '1800.00', decreaseRemaining: '1800.00', outstanding: '800.00' });
    const overdueExpected = 1000 + 500 + 800 + (P2_DUE_PAST ? 300 : 0);
    expect(p.totals.overdue).toBe(`${overdueExpected}.00`);
    expect(p.items.find((i) => i.description === 'E1 эхний үлдэгдэл')!.document).toEqual({ type: 'other', id: null, number: null });
    const invItem = p.items.find((i) => i.document?.type === 'sales_invoice')!;
    expect(invItem).toMatchObject({ amount: '800.00', direction: 'debit', overdue: true });
    expect(invItem.document!.number).toBe(invoiceNumber);
    expect(p.items.filter((i) => i.document?.type === 'cash_receipt')).toHaveLength(2);
    // decrease lines are never overdue
    expect(p.items.filter((i) => i.direction === 'credit').every((i) => !i.overdue && i.daysOverdue === 0)).toBe(true);

    const pg = (await A.get('/arap/items?side=receivable&status=all&pageSize=2&page=2').expect(200)).body as Page;
    expect(pg.items).toHaveLength(2);
    expect(pg.total).toBe(7);
    expect(pg.totals).toMatchObject({ increase: '2600.00', decrease: '1800.00' });
    expect((await items(`&partnerId=${P2}`)).total).toBe(1);
    expect((await items('&direction=decrease')).totals).toMatchObject({ increase: '0.00', decrease: '1800.00' });
    expect((await items('&overdue=true')).total).toBe(3 + (P2_DUE_PAST ? 1 : 0));
    expect((await items(`&search=${encodeURIComponent(invoiceNumber)}`)).total).toBe(1);
    expect((await items('&from=2026-03-01&to=2026-03-31')).total).toBe(3);
    expect((await A.get('/arap/items?side=payable').expect(200)).body.total).toBe(0);
    await A.get('/arap/items').expect(400);
  });

  it('validates settlements: over-settle, partner, account, direction, permissions', async () => {
    const e1 = await byDesc('E1 эхний үлдэгдэл');
    const e4 = await byDesc('E4 Бат');
    const e3 = await byDesc('E3 урьдчилгаа');
    const rc = (await items()).items.find((i) => i.direction === 'credit' && i.amount === '1200.00')!;
    await settle(e1.lineId, rc.lineId, '1200.00').expect(400); // E1 үлдэгдлээс их
    await settle(e1.lineId, rc.lineId, '0').expect(400);
    await settle(e4.lineId, rc.lineId, '10.00').expect(400); // өөр харилцагч
    await settle(e1.lineId, e3.lineId, '10.00').expect(400); // өөр данс
    await settle(rc.lineId, e1.lineId, '10.00').expect(400); // чиглэл буруу
    await settle(e1.lineId, '00000000-0000-4000-8000-000000000000', '10.00').expect(404);
    await client(ctx, companyA, 'viewer').post('/arap/settlements', { debitLineId: e1.lineId, creditLineId: rc.lineId, amount: '1.00' }).expect(403);
    await client(ctx, companyB).get(`/arap/items/${e1.lineId}`).expect(404);
  });

  it('partial settle -> remaining; detail shows counterpart; delete reopens', async () => {
    const e1 = await byDesc('E1 эхний үлдэгдэл');
    const rc = (await items()).items.find((i) => i.direction === 'credit' && i.amount === '1200.00')!;
    const s = (await settle(e1.lineId, rc.lineId, '400.00').expect(201)).body;
    expect(s).toMatchObject({ amount: '400.00', kind: 'manual', partnerId: P1 });
    await settle(e1.lineId, rc.lineId, '700.00').expect(400); // E1 үлдэгдэл 600
    expect(await fresh(e1.lineId)).toMatchObject({ settled: '400.00', remaining: '600.00', status: 'open' });
    const d = await fresh(rc.lineId);
    expect(d).toMatchObject({ remaining: '800.00' });
    expect((d as unknown as { settlements: { counterpart: Item }[] }).settlements[0].counterpart.lineId).toBe(e1.lineId);
    await A.del(`/arap/settlements/${s.id}`).expect(204);
    await A.del(`/arap/settlements/${s.id}`).expect(404);
    expect(await fresh(e1.lineId)).toMatchObject({ settled: '0.00', remaining: '1000.00' });
    await settle(e1.lineId, rc.lineId, '1000.00').expect(201);
    expect(await fresh(e1.lineId)).toMatchObject({ remaining: '0.00', status: 'settled' });
    expect(await fresh(rc.lineId)).toMatchObject({ remaining: '200.00' });
  });

  it('candidates: same partner/account, opposite direction, open only', async () => {
    const rc = (await items()).items.find((i) => i.direction === 'credit' && i.amount === '1200.00')!;
    const c = (await A.get(`/arap/items/${rc.lineId}/candidates`).expect(200)).body as Item[];
    expect(c.every((i) => i.direction === 'debit' && i.partnerId === P1 && i.remaining !== '0.00')).toBe(true);
    expect(c).toHaveLength(2); // E2 + нэхэмжлэх
    expect(c[0].description).toBe('E2 гар бичилт');
  });

  it('auto-settle FIFO: oldest debit first', async () => {
    const r = (await A.post('/arap/settlements/auto', { partnerId: P1, side: 'receivable' }).expect(200)).body;
    // E1 хаагдсан; RC1 үлдэгдэл 200 → E2, RC2 500 → E2 300 + нэхэмжлэх 200
    expect(r).toEqual({ created: 3, amount: '700.00' });
    expect(await byDesc('E2 гар бичилт')).toMatchObject({ remaining: '0.00' });
    expect((await A.post('/arap/settlements/auto', { partnerId: P1, side: 'receivable' }).expect(200)).body).toEqual({ created: 0, amount: '0.00' });
    const inv = (await items()).items.find((i) => i.document?.type === 'sales_invoice')!;
    expect(inv.remaining).toBe('600.00');
  });

  it('summary: totals, aging, top partners', async () => {
    const s = (await A.get('/arap/summary?date=2026-12-31').expect(200)).body;
    // нэмэгдүүлэх үлдэгдэл: нэхэмжлэх 600 + Бат 300; бууруулах: E3 100
    expect(s.receivable).toMatchObject({ outstanding: '800.00', unappliedCredits: '100.00', openItemCount: 3, partnerCount: 2 });
    expect(s.receivable.overdue).toBe('600.00');
    expect(s.receivable.aging).toEqual({ current: '300.00', d1_30: '0.00', d31_60: '0.00', d61_90: '0.00', over90: '600.00' });
    expect(s.receivable.topPartners[0]).toMatchObject({ partnerId: P1, outstanding: '500.00' });
    expect(s.payable).toMatchObject({ outstanding: '0.00', openItemCount: 0, partnerCount: 0 });
    expect(s.unassignedLines).toBe(1);
    const asOf = (await A.get('/arap/summary?date=2026-04-20').expect(200)).body;
    expect(asOf.date).toBe('2026-04-20');
    expect(asOf.receivable.aging.d1_30).toBe('600.00'); // нэхэмжлэх due 04-10 → 10 хоног
    await A.get('/arap/summary?date=bad').expect(400);
  });

  it('invoicing: allocation creates a settlement; cancelling the cash document reopens the invoice and pairs reversal', async () => {
    // нэхэмжлэхийн үлдэгдэл 600: RC2 дууссан тул шинэ орлого хийж тулгана
    const cash = ((await A.get('/treasury/accounts').expect(200)).body as { id: string; kind: string }[]).find((x) => x.kind === 'cash')!;
    // Цуцлалтад кассын үлдэгдэл хүрэхийн тулд тооцоогүй орлого нэмнэ
    const fund = (await A.post('/treasury/documents', { type: 'receipt', cashBankAccountId: cash.id, date: '2026-04-15', counterAccountId: a('6101'), amount: '5000.00', description: 'Нэмэлт' }).expect(201)).body;
    await A.post(`/treasury/documents/${fund.id}/post`).expect(200);
    const rc3 = await receipt(cash.id, P1, '250.00', '2026-05-01');
    const al = (await A.post('/invoicing/allocations', { cashDocumentId: rc3.id, invoiceId, amount: '250.00' }).expect(201)).body;
    const inv = (await A.get(`/invoicing/sales-invoices/${invoiceId}`).expect(200)).body;
    expect(inv).toMatchObject({ paidAmount: '450.00', outstanding: '350.00' }); // 200 (auto) + 250
    const settlementKinds = async () => {
      const it = (await items()).items.find((i) => i.document?.id === rc3.id)!;
      return { it, d: await fresh(it.lineId) };
    };
    let { it, d } = await settlementKinds();
    expect(it.remaining).toBe('0.00');
    expect((d as unknown as { settlements: { id: string; kind: string }[] }).settlements.map((x) => x.kind)).toEqual(['allocation']);
    expect((d as unknown as { settlements: { id: string }[] }).settlements[0].id).toBe(al.id);

    const cres = await A.post(`/treasury/documents/${rc3.id}/cancel`, { date: '2026-05-10' });
    if (cres.status !== 200) throw new Error(JSON.stringify(cres.body));
    const inv2 = (await A.get(`/invoicing/sales-invoices/${invoiceId}`).expect(200)).body;
    expect(inv2).toMatchObject({ paidAmount: '200.00', outstanding: '600.00' });
    ({ it, d } = await settlementKinds());
    const sts = (d as unknown as { settlements: { id: string; kind: string }[] }).settlements;
    expect(sts.map((x) => x.kind)).toEqual(['reversal']);
    expect(it).toMatchObject({ status: 'settled' });
    await A.del(`/arap/settlements/${sts[0].id}`).expect(409);
  });

  it('invoice with a manual settlement counts as paid and cannot be cancelled', async () => {
    const inv = (await items()).items.find((i) => i.document?.type === 'sales_invoice')!;
    expect(inv.remaining).toBe('600.00');
    const cash = ((await A.get('/treasury/accounts').expect(200)).body as { id: string; kind: string }[]).find((x) => x.kind === 'cash')!;
    const rc4 = await receipt(cash.id, P1, '100.00', '2026-06-01');
    const rc4Line = (await items()).items.find((i) => i.document?.id === rc4.id)!;
    const s = (await settle(inv.lineId, rc4Line.lineId, '100.00').expect(201)).body;
    expect(await A.get(`/invoicing/sales-invoices/${invoiceId}`).then((r) => r.body)).toMatchObject({ paidAmount: '300.00', outstanding: '500.00', paymentStatus: 'partial' });
    const allocs = (await A.get(`/invoicing/allocations?invoiceId=${invoiceId}`).expect(200)).body as { id: string; cashDocumentId: string }[];
    expect(allocs.some((x) => x.id === s.id && x.cashDocumentId === rc4.id)).toBe(true);
    await A.post(`/invoicing/sales-invoices/${invoiceId}/cancel`, { date: '2026-06-02' }).expect(409);
    await A.del(`/arap/settlements/${s.id}`).expect(204);
    const un = (await A.get(`/invoicing/unallocated-payments?partnerId=${P1}&kind=sales`).expect(200)).body as { cashDocumentId: string; unallocatedAmount: string }[];
    expect(un).toEqual([expect.objectContaining({ cashDocumentId: rc4.id, unallocatedAmount: '100.00' })]);
  });

  it('reversing a manual entry reopens its settlements and pairs a reversal settlement', async () => {
    const e2 = await byDesc('E2 гар бичилт');
    expect(e2.remaining).toBe('0.00');
    await A.post(`/ledger/journal-entries/${e2.entryId}/reverse`, { date: '2026-12-02' }).expect(200);
    const after = await fresh(e2.lineId);
    expect(after).toMatchObject({ status: 'settled', settled: '500.00' });
    expect((after as unknown as { settlements: { kind: string }[] }).settlements.map((x) => x.kind)).toEqual(['reversal']);
    // E2-д хаагдсан RC1 (200) ба RC2 (300) дахин нээгдсэн: E3 100 + 200 + 300 + RC4 100
    const dec = (await A.get('/arap/items?side=receivable&direction=decrease&pageSize=200').expect(200)).body as Page;
    expect(dec.totals.decreaseRemaining).toBe('700.00');
  });

  it('accounts: partnerLedger update rules', async () => {
    const accs = (await A.get('/ledger/accounts').expect(200)).body as { id: string; code: string }[];
    const id = (c: string) => accs.find((x) => x.code === c)!.id;
    await A.patch(`/ledger/accounts/${id('1201')}`, { partnerLedger: null }).expect(409); // тулгалттай
    await A.patch(`/ledger/accounts/${id('1200')}`, { partnerLedger: 'receivable' }).expect(400); // бүлэг
    await A.patch(`/ledger/accounts/${id('6101')}`, { partnerLedger: 'receivable' }).expect(400); // орлого
    expect((await A.patch(`/ledger/accounts/${id('1305')}`, { partnerLedger: 'receivable' }).expect(200)).body.partnerLedger).toBe('receivable');
    expect((await A.patch(`/ledger/accounts/${id('1305')}`, { partnerLedger: null }).expect(200)).body.partnerLedger).toBeNull();
    const created = (await A.post('/ledger/accounts', { code: '1307', name: 'Тест авлага', type: 'asset', parentId: id('1300'), partnerLedger: 'receivable' }).expect(201)).body;
    expect(created.partnerLedger).toBe('receivable');
    await B.get('/arap/summary').expect(200);
  });
});
