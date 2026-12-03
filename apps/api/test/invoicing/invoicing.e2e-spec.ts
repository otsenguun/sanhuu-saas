import { accountIds, type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import {
  createInvoicingTestApp,
  createPartyPartner,
  destroyInvoicingTestApp,
  setCompanyVatPayer,
  setPartnerActive,
} from './invoicing-test-app';

jest.setTimeout(90_000);

interface InvoiceDto {
  id: string;
  kind: string;
  number: string | null;
  status: string;
  netAmount: string;
  vatAmount: string;
  totalAmount: string;
  paidAmount: string;
  outstanding: string;
  paymentStatus: string;
  journalEntryId: string | null;
  reversalEntryId: string | null;
  vatDeductible: boolean;
  dueDate: string;
  lines: { netAmount: string; vatAmount: string; totalAmount: string; vatRate: string; quantity: string }[];
  allocations: { id: string; amount: string; isActive: boolean }[];
}
interface EntryDto {
  id: string;
  number: string;
  status: string;
  source: string;
  reference: string | null;
  reversedById: string | null;
  lines: { accountCode: string; debit: string; credit: string; partnerId?: string | null }[];
}
interface CashAccountDto {
  id: string;
  kind: 'cash' | 'bank';
}

describe('Invoicing: settings, invoices, allocations, reports (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let companyB: string;
  let A: Client;
  let B: Client;
  let a: (code: string) => string;
  let b: (code: string) => string;
  let cashA: CashAccountDto;
  let bankA: CashAccountDto;
  let C1: string; // Алтан ХХК (худалдан авагч)
  let C2: string; // Бат ХХК
  let C3: string; // идэвхгүй болгох
  let S1: string; // Сэлэнгэ ХХК (зөвхөн нийлүүлэгч)
  let CB: string;
  let SB: string;

  const inv: Record<string, InvoiceDto> = {};
  const docs: Record<string, { id: string; journalEntryId: string }> = {};

  const line = (account: string, quantity: string, unitPrice: string, vatTreatment: string, description = 'Мөр') => ({
    description,
    accountId: a(account),
    quantity,
    unitPrice,
    vatTreatment,
  });
  const sales = (partnerId: string, date: string, lines: object[], dueDate?: string) => ({ partnerId, date, dueDate, lines });
  const createSales = async (api: Client, body: object): Promise<InvoiceDto> =>
    (await api.post('/invoicing/sales-invoices', body).expect(201)).body;
  const postInvoice = async (api: Client, kind: 'sales' | 'purchase', id: string): Promise<InvoiceDto> =>
    (await api.post(`/invoicing/${kind}-invoices/${id}/post`).expect(200)).body;
  const getInvoice = async (api: Client, kind: 'sales' | 'purchase', id: string): Promise<InvoiceDto> =>
    (await api.get(`/invoicing/${kind}-invoices/${id}`).expect(200)).body;
  const entry = async (api: Client, id: string): Promise<EntryDto> => (await api.get(`/ledger/journal-entries/${id}`).expect(200)).body;
  const ledgerLines = (e: EntryDto) => e.lines.map((l) => [l.accountCode, l.debit, l.credit, l.partnerId ?? null]);
  const cashDoc = async (o: {
    type: 'receipt' | 'payment';
    account: CashAccountDto;
    counter: string;
    partnerId: string | null;
    amount: string;
    date: string;
    post?: boolean;
  }) => {
    const d = await A.post('/treasury/documents', {
      type: o.type,
      cashBankAccountId: o.account.id,
      date: o.date,
      counterAccountId: a(o.counter),
      partnerId: o.partnerId,
      amount: o.amount,
      description: 'Тест төлбөр',
    }).expect(201);
    if (o.post === false) return d.body as { id: string; journalEntryId: string };
    return (await A.post(`/treasury/documents/${d.body.id}/post`).expect(200)).body as { id: string; journalEntryId: string };
  };
  const allocate = (api: Client, cashDocumentId: string, invoiceId: string, amount: string) =>
    api.post('/invoicing/allocations', { cashDocumentId, invoiceId, amount });

  beforeAll(async () => {
    ctx = await createInvoicingTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Б ХХК' });
    await setCompanyVatPayer(ctx, companyA, true);
    A = client(ctx, companyA);
    B = client(ctx, companyB);
    a = await accountIds(A);
    b = await accountIds(B);
    C1 = await createPartyPartner(ctx, companyA, { name: 'Алтан ХХК', regNo: '1234567' });
    C2 = await createPartyPartner(ctx, companyA, { name: 'Бат ХХК', regNo: '7654321' });
    C3 = await createPartyPartner(ctx, companyA, { name: 'Цэцэг ХХК' });
    S1 = await createPartyPartner(ctx, companyA, { name: 'Сэлэнгэ ХХК', regNo: '2345678', customer: false, supplier: true });
    CB = await createPartyPartner(ctx, companyB, { name: 'Б-гийн худалдан авагч' });
    SB = await createPartyPartner(ctx, companyB, { name: 'Б-гийн нийлүүлэгч', customer: false, supplier: true });
    const accs = (await A.get('/treasury/accounts').expect(200)).body as CashAccountDto[];
    cashA = accs.find((x) => x.kind === 'cash')!;
    bankA = accs.find((x) => x.kind === 'bank')!;
  });

  afterAll(() => destroyInvoicingTestApp(ctx));

  // ------------------------------------------------------------------ settings

  describe('settings & tax rates', () => {
    it('seeds settings from the standard chart on company creation', async () => {
      const s = (await A.get('/invoicing/settings').set('x-test-role', 'viewer').expect(200)).body;
      expect([s.arAccount.code, s.apAccount.code, s.outputVatAccount.code, s.inputVatAccount.code]).toEqual(['1201', '3101', '3301', '1301']);
      expect([s.defaultRevenueAccount.code, s.defaultExpenseAccount.code]).toEqual(['6101', '7319']);
      expect(s.companyIsVatPayer).toBe(true);
      expect((await B.get('/invoicing/settings').expect(200)).body.companyIsVatPayer).toBe(false);
    });

    it('PUT settings: owner/chief_accountant only; validates account types', async () => {
      const body = {
        arAccountId: a('1201'),
        apAccountId: a('3101'),
        outputVatAccountId: a('3301'),
        inputVatAccountId: a('1301'),
        defaultRevenueAccountId: a('6103'),
        defaultExpenseAccountId: a('7303'),
      };
      await client(ctx, companyA, 'accountant').put('/invoicing/settings', body).expect(403);
      await A.put('/invoicing/settings', { ...body, arAccountId: a('6101') }).expect(400);
      await A.put('/invoicing/settings', { ...body, apAccountId: a('3100') }).expect(400); // бүлэг данс
      await A.put('/invoicing/settings', { ...body, arAccountId: a('1101') }).expect(400); // касс
      const res = await client(ctx, companyA, 'chief_accountant').put('/invoicing/settings', body).expect(200);
      expect(res.body.defaultRevenueAccount.code).toBe('6103');
    });

    it('lists effective-dated VAT rates', async () => {
      const rates = (await A.get('/invoicing/tax-rates?code=VAT').expect(200)).body as { rate: string; effectiveFrom: string }[];
      expect(rates).toContainEqual(expect.objectContaining({ rate: '10.00', effectiveFrom: '2007-01-01' }));
    });
  });

  // ------------------------------------------------------------------ sales

  describe('sales invoices', () => {
    it('creates a draft with per-line computed net / VAT (half-up) and totals', async () => {
      const d = await createSales(
        A,
        sales(
          C1,
          '2026-03-05',
          [line('6101', '3', '1000.00', 'standard', 'Бараа'), line('6103', '1.5', '333.33', 'standard', 'Үйлчилгээ'), line('6101', '1', '200.00', 'zero', 'Экспорт')],
          '2026-03-20',
        ),
      );
      expect(d).toMatchObject({ status: 'draft', number: null, netAmount: '3700.00', vatAmount: '350.00', totalAmount: '4050.00', outstanding: '0.00' });
      expect(d.lines.map((l) => [l.netAmount, l.vatAmount, l.vatRate])).toEqual([
        ['3000.00', '300.00', '10.00'],
        ['500.00', '50.00', '10.00'], // 1.5 × 333.33 = 499.995 → 500.00
        ['200.00', '0.00', '0.00'],
      ]);
      inv.s1 = d;
    });

    it('validates partner role/activity, accounts and dates', async () => {
      await A.post('/invoicing/sales-invoices', sales(S1, '2026-03-05', [line('6101', '1', '10.00', 'none')])).expect(400);
      await A.post('/invoicing/sales-invoices', sales(C1, '2026-03-05', [line('6100', '1', '10.00', 'none')])).expect(400);
      await A.post('/invoicing/sales-invoices', sales(C1, '2026-03-05', [line('7303', '1', '10.00', 'none')])).expect(400);
      await A.post('/invoicing/sales-invoices', sales(C1, '2026-03-05', [line('6101', '1', '10.00', 'none')], '2026-03-01')).expect(400);
      await A.post('/invoicing/sales-invoices', sales(C1, '2026-03-05', [])).expect(400);
      await A.post('/invoicing/sales-invoices', sales(C1, '2026-03-05', [line('6101', '0', '10.00', 'none')])).expect(400);
    });

    it('posts: БН number, invoicing ledger entry Dr AR (partner) / Cr revenue per line / Cr output VAT', async () => {
      const p = await postInvoice(A, 'sales', inv.s1.id);
      expect(p).toMatchObject({ status: 'posted', number: 'БН-2026-000001', paymentStatus: 'unpaid', outstanding: '4050.00' });
      const e = await entry(A, p.journalEntryId!);
      expect(e).toMatchObject({ status: 'posted', source: 'invoicing', reference: 'БН-2026-000001' });
      expect(ledgerLines(e)).toEqual([
        ['1201', '4050.00', '0.00', C1],
        ['6101', '0.00', '3000.00', null],
        ['6103', '0.00', '500.00', null],
        ['6101', '0.00', '200.00', null],
        ['3301', '0.00', '350.00', null],
      ]);
      inv.s1 = p;
      await A.post(`/invoicing/sales-invoices/${p.id}/post`).expect(409);
      await A.put(`/invoicing/sales-invoices/${p.id}`, sales(C1, '2026-03-05', [line('6101', '1', '1.00', 'none')])).expect(409);
      await A.del(`/invoicing/sales-invoices/${p.id}`).expect(409);
    });

    it('numbering is gapless: a failed post (inactive partner) consumes no number', async () => {
      const d = await createSales(A, sales(C3, '2026-03-06', [line('6101', '1', '100.00', 'standard')]));
      await setPartnerActive(ctx, companyA, C3, false);
      await A.post(`/invoicing/sales-invoices/${d.id}/post`).expect(400);
      expect((await getInvoice(A, 'sales', d.id)).status).toBe('draft');
      await A.del(`/invoicing/sales-invoices/${d.id}`).expect(204);

      inv.s2 = await postInvoice(A, 'sales', (await createSales(A, sales(C1, '2026-03-10', [line('6103', '2', '500.00', 'standard')], '2026-04-15'))).id);
      expect(inv.s2).toMatchObject({ number: 'БН-2026-000002', totalAmount: '1100.00' });
      inv.s3 = await postInvoice(A, 'sales', (await createSales(A, sales(C2, '2026-06-01', [line('6101', '1', '400.00', 'exempt')], '2026-06-20'))).id);
      inv.s4 = await postInvoice(A, 'sales', (await createSales(A, sales(C2, '2026-06-10', [line('6101', '1', '1000.00', 'standard')], '2026-07-15'))).id);
      expect([inv.s3.number, inv.s4.number]).toEqual(['БН-2026-000003', 'БН-2026-000004']);
      expect(inv.s3.vatAmount).toBe('0.00');
    });

    it('invoicing entries cannot be changed from the journal (409)', async () => {
      const id = inv.s2.journalEntryId!;
      await A.post(`/ledger/journal-entries/${id}/reverse`, { date: '2026-03-31' }).expect(409);
      await A.del(`/ledger/journal-entries/${id}`).expect(409);
      await A.post(`/ledger/journal-entries/${id}/post`).expect(409);
      await A.put(`/ledger/journal-entries/${id}`, {
        date: '2026-03-10',
        description: 'x',
        lines: [
          { accountId: a('1201'), debit: '1.00', credit: '0' },
          { accountId: a('6101'), debit: '0', credit: '1.00' },
        ],
      }).expect(409);
    });
  });

  // ------------------------------------------------------------------ purchases

  describe('purchase invoices', () => {
    it('posts ХН with Dr expense/asset per line, Dr input VAT, Cr AP (partner)', async () => {
      await A.post('/invoicing/purchase-invoices', { partnerId: C1, date: '2026-03-12', lines: [line('7303', '1', '1.00', 'none')] }).expect(400);
      await A.post('/invoicing/purchase-invoices', { partnerId: S1, date: '2026-03-12', lines: [line('6101', '1', '1.00', 'none')] }).expect(400);
      await A.post('/invoicing/purchase-invoices', { partnerId: S1, date: '2026-03-12', lines: [line('1103', '1', '1.00', 'none')] }).expect(400);
      const d = (
        await A.post('/invoicing/purchase-invoices', {
          partnerId: S1,
          date: '2026-03-12',
          dueDate: '2026-04-12',
          supplierInvoiceNumber: 'INV-77',
          lines: [line('7303', '1', '1000.00', 'standard', 'Түрээс'), line('1504', '10', '55.55', 'standard', 'Бараа'), line('7313', '1', '100.00', 'exempt', 'Шимтгэл')],
        }).expect(201)
      ).body as InvoiceDto;
      expect(d).toMatchObject({ netAmount: '1655.50', vatAmount: '155.55', totalAmount: '1811.05' });
      const p = await postInvoice(A, 'purchase', d.id);
      expect(p).toMatchObject({ number: 'ХН-2026-000001', vatDeductible: true });
      expect(ledgerLines(await entry(A, p.journalEntryId!))).toEqual([
        ['7303', '1000.00', '0.00', null],
        ['1504', '555.50', '0.00', null],
        ['7313', '100.00', '0.00', null],
        ['1301', '155.55', '0.00', null],
        ['3101', '0.00', '1811.05', S1],
      ]);
      inv.p1 = p;
      // Төрөл таарахгүй бол 404
      await A.get(`/invoicing/sales-invoices/${p.id}`).expect(404);
    });
  });

  // ------------------------------------------------------------------ non-VAT payer

  describe('non-VAT-payer company', () => {
    const bLine = (account: string, unitPrice: string, vatTreatment: string) => ({
      description: 'Мөр',
      accountId: b(account),
      quantity: '2',
      unitPrice,
      vatTreatment,
    });

    it('sales allow only "none" and post without a VAT line', async () => {
      const bad = await B.post('/invoicing/sales-invoices', { partnerId: CB, date: '2026-03-05', lines: [bLine('6101', '250.00', 'standard')] }).expect(400);
      expect(JSON.stringify(bad.body.message)).toContain('НӨАТ төлөгч биш');
      await B.post('/invoicing/sales-invoices', { partnerId: CB, date: '2026-03-05', lines: [bLine('6101', '250.00', 'zero')] }).expect(400);
      const d = (await B.post('/invoicing/sales-invoices', { partnerId: CB, date: '2026-03-05', lines: [bLine('6101', '250.00', 'none')] }).expect(201)).body;
      const p = await postInvoice(B, 'sales', d.id);
      expect(p).toMatchObject({ number: 'БН-2026-000001', vatAmount: '0.00', totalAmount: '500.00' });
      expect(ledgerLines(await entry(B, p.journalEntryId!))).toEqual([
        ['1201', '500.00', '0.00', CB],
        ['6101', '0.00', '500.00', null],
      ]);
      inv.b1 = p;
    });

    it('purchases with supplier VAT capitalize it (no input VAT)', async () => {
      const d = (await B.post('/invoicing/purchase-invoices', { partnerId: SB, date: '2026-03-06', lines: [bLine('7303', '500.00', 'standard')] }).expect(201)).body;
      const p = await postInvoice(B, 'purchase', d.id);
      expect(p).toMatchObject({ totalAmount: '1100.00', vatAmount: '100.00', vatDeductible: false });
      expect(ledgerLines(await entry(B, p.journalEntryId!))).toEqual([
        ['7303', '1100.00', '0.00', null],
        ['3101', '0.00', '1100.00', SB],
      ]);
      const reg = (await B.get('/invoicing/reports/vat-register?year=2026&month=3').expect(200)).body;
      expect([reg.output.rows.length, reg.input.rows.length, reg.difference]).toEqual([0, 0, '0.00']);
    });
  });

  // ------------------------------------------------------------------ allocations

  describe('payment allocation', () => {
    beforeAll(async () => {
      docs.r1 = await cashDoc({ type: 'receipt', account: cashA, counter: '1201', partnerId: C1, amount: '3000.00', date: '2026-03-15' });
      docs.r2 = await cashDoc({ type: 'receipt', account: bankA, counter: '1201', partnerId: C1, amount: '2000.00', date: '2026-03-20' });
      docs.rC2 = await cashDoc({ type: 'receipt', account: bankA, counter: '1201', partnerId: C2, amount: '500.00', date: '2026-03-21' });
      docs.rWrong = await cashDoc({ type: 'receipt', account: cashA, counter: '6101', partnerId: C1, amount: '100.00', date: '2026-03-21' });
      docs.rDraft = await cashDoc({ type: 'receipt', account: cashA, counter: '1201', partnerId: C1, amount: '100.00', date: '2026-03-21', post: false });
      docs.p1 = await cashDoc({ type: 'payment', account: bankA, counter: '3101', partnerId: S1, amount: '1811.05', date: '2026-03-25' });
    });

    it('allocates a receipt to a sales invoice → partial', async () => {
      const res = await allocate(A, docs.r1.id, inv.s1.id, '3000.00').expect(201);
      expect(res.body).toMatchObject({ amount: '3000.00', isActive: true, invoiceNumber: 'БН-2026-000001' });
      const i = await getInvoice(A, 'sales', inv.s1.id);
      expect(i).toMatchObject({ paidAmount: '3000.00', outstanding: '1050.00', paymentStatus: 'partial' });
      await allocate(A, docs.r1.id, inv.s2.id, '1.00').expect(400); // баримт бүрэн тулгагдсан
    });

    it('enforces invoice outstanding, document remainder and uniqueness', async () => {
      await allocate(A, docs.r2.id, inv.s1.id, '1500.00').expect(400);
      await allocate(A, docs.r2.id, inv.s1.id, '1050.00').expect(201);
      expect((await getInvoice(A, 'sales', inv.s1.id)).paymentStatus).toBe('paid');
      await allocate(A, docs.r2.id, inv.s2.id, '1000.00').expect(400); // баримтын үлдэгдэл 950
      await allocate(A, docs.r2.id, inv.s2.id, '950.00').expect(201);
      await allocate(A, docs.r2.id, inv.s2.id, '0.01').expect(409);
      const s2 = await getInvoice(A, 'sales', inv.s2.id);
      expect(s2).toMatchObject({ paidAmount: '950.00', outstanding: '150.00', paymentStatus: 'partial' });
      const list = (await A.get(`/invoicing/sales-invoices?paymentStatus=paid`).expect(200)).body;
      expect(list.items.map((x: InvoiceDto) => x.number)).toEqual(['БН-2026-000001']);
    });

    it('rejects wrong partner, direction, counter account and unposted documents', async () => {
      await allocate(A, docs.rC2.id, inv.s2.id, '10.00').expect(400);
      await allocate(A, docs.p1.id, inv.s2.id, '10.00').expect(400);
      await allocate(A, docs.r1.id, inv.p1.id, '10.00').expect(400);
      await allocate(A, docs.rWrong.id, inv.s2.id, '10.00').expect(400);
      await allocate(A, docs.rDraft.id, inv.s2.id, '10.00').expect(400);
      const draft = await createSales(A, sales(C1, '2026-03-22', [line('6101', '1', '10.00', 'none')]));
      await allocate(A, docs.rC2.id, draft.id, '10.00').expect(400);
    });

    it('allocates a payment to a purchase invoice → paid; lists unallocated payments', async () => {
      await allocate(A, docs.p1.id, inv.p1.id, '1811.05').expect(201);
      expect((await getInvoice(A, 'purchase', inv.p1.id)).paymentStatus).toBe('paid');
      const un = (await A.get(`/invoicing/unallocated-payments?partnerId=${C2}&kind=sales`).expect(200)).body;
      expect(un).toEqual([expect.objectContaining({ cashDocumentId: docs.rC2.id, unallocatedAmount: '500.00' })]);
      expect((await A.get(`/invoicing/unallocated-payments?partnerId=${C1}&kind=sales`).expect(200)).body).toEqual([]);
    });

    it('cancelled cash documents stop counting', async () => {
      await A.post(`/treasury/documents/${docs.r2.id}/cancel`, { date: '2026-03-28' }).expect(200);
      expect(await getInvoice(A, 'sales', inv.s1.id)).toMatchObject({ paidAmount: '3000.00', paymentStatus: 'partial' });
      const s2 = await getInvoice(A, 'sales', inv.s2.id);
      expect(s2).toMatchObject({ paidAmount: '0.00', outstanding: '1100.00', paymentStatus: 'unpaid' });
      // Мөнгөн баримт цуцлагдахад тулгалт устаж (нэхэмжлэх дахин нээгдэнэ), сторно тулгалт нь allocations-д орохгүй
      expect(s2.allocations).toEqual([]);
      await allocate(A, docs.r2.id, inv.s2.id, '10.00').expect(400);
    });

    it('cancel is blocked while allocated; after removing the allocation it reverses the entry', async () => {
      await A.post(`/invoicing/sales-invoices/${inv.s1.id}/cancel`, { date: '2026-04-02' }).expect(409);
      const allocs = (await A.get(`/invoicing/allocations?invoiceId=${inv.s1.id}`).expect(200)).body as { id: string; isActive: boolean }[];
      const active = allocs.find((x) => x.isActive)!;
      await client(ctx, companyA, 'viewer').del(`/invoicing/allocations/${active.id}`).expect(403);
      await A.del(`/invoicing/allocations/${active.id}`).expect(204);
      await A.del(`/invoicing/allocations/${active.id}`).expect(404);
      await A.post(`/invoicing/sales-invoices/${inv.s1.id}/cancel`, { date: '2026-03-01' }).expect(400);
      const c = (await A.post(`/invoicing/sales-invoices/${inv.s1.id}/cancel`, { date: '2026-04-02', reason: 'Буруу' }).expect(200)).body as InvoiceDto;
      expect(c).toMatchObject({ status: 'cancelled', outstanding: '0.00' });
      const original = await entry(A, inv.s1.journalEntryId!);
      expect(original.status).toBe('reversed');
      const rev = await entry(A, c.reversalEntryId!);
      expect(rev.source).toBe('invoicing');
      expect(ledgerLines(rev)[0]).toEqual(['1201', '0.00', '4050.00', C1]);
      await A.post(`/invoicing/sales-invoices/${inv.s1.id}/cancel`, { date: '2026-04-02' }).expect(409);
      await allocate(A, docs.r1.id, inv.s1.id, '10.00').expect(400);
      const un = (await A.get(`/invoicing/unallocated-payments?partnerId=${C1}&kind=sales`).expect(200)).body;
      expect(un).toEqual([expect.objectContaining({ cashDocumentId: docs.r1.id, unallocatedAmount: '3000.00' })]);
    });
  });

  // ------------------------------------------------------------------ reports

  describe('reports', () => {
    it('AR aging as of a date (buckets by days past due)', async () => {
      const r = (await A.get('/invoicing/reports/aging?kind=sales&asOf=2026-06-30').expect(200)).body;
      expect(r.rows.map((x: { partnerName: string }) => x.partnerName)).toEqual(['Алтан ХХК', 'Бат ХХК']);
      expect(r.rows[0]).toMatchObject({ days61to90: '1100.00', total: '1100.00' });
      expect(r.rows[1]).toMatchObject({ current: '1100.00', days1to30: '400.00', total: '1500.00' });
      expect(r.totals).toEqual({ current: '1100.00', days1to30: '400.00', days31to60: '0.00', days61to90: '1100.00', over90: '0.00', total: '2600.00' });
      // 03-31: s1 хараахан цуцлагдаагүй (04-02); r1-ийн тулгалт устгагдсан, r2-ийнх цуцлагдсан тул тооцогдохгүй
      const early = (await A.get('/invoicing/reports/aging?kind=sales&asOf=2026-03-31').expect(200)).body;
      expect(early.rows[0]).toMatchObject({ partnerName: 'Алтан ХХК', current: '1100.00', days1to30: '4050.00', total: '5150.00' });
      const ap = (await A.get('/invoicing/reports/aging?kind=purchase&asOf=2026-06-30').expect(200)).body;
      expect([ap.rows.length, ap.totals.total]).toEqual([0, '0.00']);
    });

    it('statement of account ties to the ledger partner-balances report', async () => {
      const q = `partnerId=${C1}&accountId=${a('1201')}`;
      const st = (await A.get(`/invoicing/reports/statement?${q}&from=2026-01-01&to=2026-12-31`).expect(200)).body;
      expect(st.lines.map((l: { kind: string; debit: string; credit: string }) => [l.kind, l.debit, l.credit])).toEqual([
        ['invoice', '4050.00', '0.00'],
        ['invoice', '1100.00', '0.00'],
        ['payment', '0.00', '3000.00'],
        ['payment', '0.00', '2000.00'],
        ['payment_cancel', '2000.00', '0.00'],
        ['invoice_cancel', '0.00', '4050.00'],
      ]);
      expect(st.lines[0].documentNumber).toBe('БН-2026-000001');
      expect(st).toMatchObject({ closingDebit: '0.00', closingCredit: '1900.00', totalDebit: '7150.00', totalCredit: '9050.00' });
      const pb = (await A.get(`/ledger/reports/partner-balances?${q}&from=2026-01-01&to=2026-12-31`).expect(200)).body;
      expect([pb.rows[0].closingDebit, pb.rows[0].closingCredit]).toEqual([st.closingDebit, st.closingCredit]);

      const mid = (await A.get(`/invoicing/reports/statement?${q}&from=2026-03-16&to=2026-03-31`).expect(200)).body;
      const pbMid = (await A.get(`/ledger/reports/partner-balances?${q}&from=2026-03-16&to=2026-03-31`).expect(200)).body;
      expect([mid.openingDebit, mid.closingDebit]).toEqual(['2150.00', '2150.00']);
      expect([pbMid.rows[0].openingDebit, pbMid.rows[0].closingDebit]).toEqual([mid.openingDebit, mid.closingDebit]);
      expect(mid.lines.map((l: { balance: string }) => l.balance)).toEqual(['150.00', '2150.00']);

      await A.get(`/invoicing/reports/statement?partnerId=${C1}&accountId=${a('1200')}&from=2026-01-01&to=2026-12-31`).expect(400);
    });

    it('VAT register: totals, payable/refundable, ties to the ledger VAT accounts', async () => {
      const mar = (await A.get('/invoicing/reports/vat-register?year=2026&month=3').expect(200)).body;
      expect(mar.output.rows.map((r: { number: string; partnerRegistrationNumber: string }) => [r.number, r.partnerRegistrationNumber])).toEqual([
        ['БН-2026-000001', '1234567'],
        ['БН-2026-000002', '1234567'],
      ]);
      expect(mar.output.totals).toEqual({ taxableNet: '4500.00', zeroRatedNet: '200.00', exemptNet: '0.00', vat: '450.00' });
      expect(mar.input.rows).toEqual([expect.objectContaining({ number: 'ХН-2026-000001', supplierInvoiceNumber: 'INV-77' })]);
      expect(mar.input.totals).toEqual({ taxableNet: '1555.50', zeroRatedNet: '0.00', exemptNet: '100.00', vat: '155.55' });
      expect(mar).toMatchObject({ outputVat: '450.00', inputVat: '155.55', difference: '294.45', result: 'payable' });

      const tb = (await A.get('/ledger/reports/trial-balance?from=2026-03-01&to=2026-03-31').expect(200)).body;
      const row = (code: string) => tb.rows.find((r: { code: string }) => r.code === code);
      expect(row('3301').periodCredit).toBe(mar.outputVat);
      expect(row('1301').periodDebit).toBe(mar.inputVat);

      const apr = (await A.get('/invoicing/reports/vat-register?year=2026&month=4').expect(200)).body;
      expect(apr.output.rows).toEqual([expect.objectContaining({ number: 'БН-2026-000001', isCancellation: true, vat: '-350.00', date: '2026-04-02' })]);
      expect(apr).toMatchObject({ difference: '-350.00', result: 'refundable' });

      const jun = (await A.get('/invoicing/reports/vat-register?year=2026&month=6').expect(200)).body;
      expect(jun.output.totals).toEqual({ taxableNet: '1000.00', zeroRatedNet: '0.00', exemptNet: '400.00', vat: '100.00' });
    });
  });

  // ------------------------------------------------------------------ security

  describe('tenancy & roles', () => {
    it('other company gets 404 for invoices, allocations and statements (RLS)', async () => {
      await B.get(`/invoicing/sales-invoices/${inv.s2.id}`).expect(404);
      await B.post(`/invoicing/sales-invoices/${inv.s2.id}/post`).expect(404);
      await B.post(`/invoicing/sales-invoices/${inv.s2.id}/cancel`, { date: '2026-04-30' }).expect(404);
      await allocate(B, docs.rC2.id, inv.b1.id, '1.00').expect(404);
      await B.get(`/invoicing/reports/statement?partnerId=${C1}&accountId=${a('1201')}&from=2026-01-01&to=2026-12-31`).expect(404);
      const list = (await B.get('/invoicing/sales-invoices').expect(200)).body;
      expect(list.items.map((x: InvoiceDto) => x.id)).toEqual([inv.b1.id]);
      expect((await B.get(`/invoicing/allocations?invoiceId=${inv.s2.id}`).expect(200)).body).toEqual([]);
    });

    it('viewer is read-only; cashier cannot write invoices', async () => {
      const viewer = client(ctx, companyA, 'viewer');
      await viewer.get('/invoicing/sales-invoices').expect(200);
      await viewer.get(`/invoicing/purchase-invoices/${inv.p1.id}`).expect(200);
      await viewer.get('/invoicing/reports/vat-register?year=2026&month=3').expect(200);
      await viewer.post('/invoicing/sales-invoices', sales(C1, '2026-03-05', [line('6101', '1', '1.00', 'none')])).expect(403);
      await viewer.post(`/invoicing/sales-invoices/${inv.s2.id}/cancel`, { date: '2026-04-30' }).expect(403);
      await viewer.post('/invoicing/allocations', { cashDocumentId: docs.rC2.id, invoiceId: inv.s4.id, amount: '1.00' }).expect(403);
      await client(ctx, companyA, 'cashier').post('/invoicing/sales-invoices', sales(C1, '2026-03-05', [line('6101', '1', '1.00', 'none')])).expect(403);
      await client(ctx, companyA, 'accountant').post('/invoicing/allocations', { cashDocumentId: docs.rC2.id, invoiceId: inv.s4.id, amount: '100.00' }).expect(201);
    });
  });
});
