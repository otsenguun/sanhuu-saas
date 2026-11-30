import { accountIds, type Client, client, createCompany } from '../ledger/ledger-test-app';
import { createPartyPartner, setCompanyVatPayer } from '../invoicing/invoicing-test-app';
import { createEbarimtTestApp, destroyEbarimtTestApp, type EbarimtTestContext } from './ebarimt-test-app';

jest.setTimeout(90_000);

interface ReceiptDto {
  id: string;
  sourceId: string;
  sourceNumber: string | null;
  type: string;
  customerTin: string | null;
  totalAmount: string;
  vatAmount: string;
  status: string;
  ddtd: string | null;
  lottery: string | null;
  error: string | null;
  attempts: number;
  returnedAt: string | null;
  payload?: { receipts: { taxType: string; totalAmount: string; totalVAT: string }[]; type: string; customerTin?: string };
}

const SETTINGS = {
  enabled: true,
  merchantTin: '37900846788',
  districtCode: '0101',
  branchNo: '001',
  posNo: '001',
  posApiBaseUrl: 'http://localhost:7080',
  autoIssue: false,
};

describe('E-barimt (e2e, fake PosAPI)', () => {
  let ctx: EbarimtTestContext;
  let companyA: string;
  let companyB: string;
  let A: Client;
  let B: Client;
  let a: (code: string) => string;
  let orgVat: string; // НӨАТ төлөгч байгууллага, регистртэй
  let orgNoVat: string;

  const line = (account: string, quantity: string, unitPrice: string, vatTreatment: string) => ({
    description: 'Бараа',
    accountId: a(account),
    quantity,
    unitPrice,
    vatTreatment,
  });
  const newPostedInvoice = async (partnerId: string, lines?: object[]): Promise<string> => {
    const inv = (
      await A.post('/invoicing/sales-invoices', {
        partnerId,
        date: '2026-03-15',
        lines: lines ?? [line('6101', '2', '100', 'standard'), line('6101', '1', '50', 'exempt')],
      }).expect(201)
    ).body;
    await A.post(`/invoicing/sales-invoices/${inv.id}/post`).expect(200);
    return inv.id;
  };
  const issue = (api: Client, body: object) => api.post('/ebarimt/receipts', body);
  const getReceipt = async (id: string): Promise<ReceiptDto> => (await A.get(`/ebarimt/receipts/${id}`).expect(200)).body;

  beforeAll(async () => {
    ctx = await createEbarimtTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Б ХХК' });
    await setCompanyVatPayer(ctx, companyA, true);
    A = client(ctx, companyA);
    B = client(ctx, companyB);
    a = await accountIds(A);
    orgVat = await createPartyPartner(ctx, companyA, { name: 'Алтан ХХК', regNo: '1234567', vatPayer: true });
    orgNoVat = await createPartyPartner(ctx, companyA, { name: 'Бат ХХК', regNo: '7654321', vatPayer: false });
    ctx.tinMap.set('1234567', '11223344556');
  });
  beforeEach(() => ctx.pos.reset());
  afterAll(() => destroyEbarimtTestApp(ctx));

  describe('settings', () => {
    it('returns disabled defaults, then saves; roles enforced', async () => {
      const d = (await A.get('/ebarimt/settings').set('x-test-role', 'viewer').expect(200)).body;
      expect(d).toMatchObject({ enabled: false, posApiBaseUrl: 'http://localhost:7080', updatedAt: null });
      await A.put('/ebarimt/settings', SETTINGS).set('x-test-role', 'accountant').expect(403);
      await A.put('/ebarimt/settings', { ...SETTINGS, merchantTin: '' }).expect(400);
      await A.put('/ebarimt/settings', { ...SETTINGS, posApiBaseUrl: 'ftp://x' }).expect(400);
      const s = (await A.put('/ebarimt/settings', { ...SETTINGS, posApiBaseUrl: 'http://pos.local:7080/' }).expect(200)).body;
      expect(s).toMatchObject({ enabled: true, merchantTin: SETTINGS.merchantTin, posApiBaseUrl: 'http://pos.local:7080' });
      expect((await A.get('/ebarimt/settings').expect(200)).body.updatedAt).not.toBeNull();
      expect((await B.get('/ebarimt/settings').expect(200)).body.enabled).toBe(false);
    });

    it('refuses to issue while disabled', async () => {
      await issue(B, { invoiceId: '00000000-0000-4000-8000-000000000000' }).expect(409);
      expect(ctx.pos.created).toHaveLength(0);
    });
  });

  describe('issue / return / retry', () => {
    it('issues a B2C receipt with taxType groups (non VAT-payer customer)', async () => {
      const invId = await newPostedInvoice(orgNoVat);
      const r = (await issue(A, { invoiceId: invId }).expect(201)).body as ReceiptDto;
      expect(r).toMatchObject({ status: 'issued', type: 'B2C_RECEIPT', ddtd: expect.stringMatching(/^DDTD/), attempts: 1, error: null });
      expect(r.sourceNumber).toMatch(/^БН-2026-/);
      expect(r.totalAmount).toBe('270.00');
      expect(r.vatAmount).toBe('20.00');
      expect(r.payload?.receipts.map((g) => g.taxType)).toEqual(['VAT_ABLE', 'VAT_FREE']);
      expect(ctx.pos.created).toHaveLength(1);
      expect(ctx.pos.created[0]).toMatchObject({ merchantTin: SETTINGS.merchantTin, districtCode: '0101', totalAmount: '270.00' });
      expect(ctx.pos.created[0].customerTin).toBeUndefined();
    });

    it('selects B2B when VAT-payer org TIN is resolvable or given', async () => {
      const id1 = await newPostedInvoice(orgVat);
      const r1 = (await issue(A, { invoiceId: id1 }).expect(201)).body as ReceiptDto;
      expect(r1).toMatchObject({ type: 'B2B_RECEIPT', customerTin: '11223344556' });
      const id2 = await newPostedInvoice(orgNoVat);
      const r2 = (await issue(A, { invoiceId: id2, customerTin: '5556667' }).expect(201)).body as ReceiptDto;
      expect(r2).toMatchObject({ type: 'B2B_RECEIPT', customerTin: '5556667' });
      ctx.tinMap.clear();
      const id3 = await newPostedInvoice(orgVat);
      expect(((await issue(A, { invoiceId: id3 }).expect(201)).body as ReceiptDto).type).toBe('B2C_RECEIPT');
      ctx.tinMap.set('1234567', '11223344556');
    });

    it('rejects duplicates, drafts and unknown invoices; viewer cannot issue', async () => {
      const invId = await newPostedInvoice(orgNoVat);
      await issue(A, { invoiceId: invId }).expect(201);
      await issue(A, { invoiceId: invId }).expect(409);
      const draft = (await A.post('/invoicing/sales-invoices', { partnerId: orgNoVat, date: '2026-03-15', lines: [line('6101', '1', '10', 'standard')] }).expect(201)).body;
      await issue(A, { invoiceId: draft.id }).expect(409);
      await issue(A, { invoiceId: '00000000-0000-4000-8000-000000000000' }).expect(404);
      await issue(A, { invoiceId: invId }).set('x-test-role', 'viewer').expect(403);
      expect(ctx.pos.created).toHaveLength(1);
    });

    it('stores failure, then retry succeeds; failed blocks a duplicate issue', async () => {
      const invId = await newPostedInvoice(orgNoVat);
      ctx.pos.failCreate = 'PosAPI хугацаандаа хариу өгсөнгүй';
      const f = (await issue(A, { invoiceId: invId }).expect(201)).body as ReceiptDto;
      expect(f).toMatchObject({ status: 'failed', ddtd: null, attempts: 1, error: expect.stringContaining('PosAPI') });
      await issue(A, { invoiceId: invId }).expect(409);
      await A.post(`/ebarimt/receipts/${f.id}/return`).expect(409);
      ctx.pos.failCreate = 'Алдаа 2';
      const f2 = (await A.post(`/ebarimt/receipts/${f.id}/retry`).expect(200)).body as ReceiptDto;
      expect(f2).toMatchObject({ status: 'failed', attempts: 2, error: 'Алдаа 2' });
      ctx.pos.failCreate = null;
      const ok = (await A.post(`/ebarimt/receipts/${f.id}/retry`).expect(200)).body as ReceiptDto;
      expect(ok).toMatchObject({ status: 'issued', attempts: 3, error: null, lottery: 'AB 12345678' });
      await A.post(`/ebarimt/receipts/${f.id}/retry`).expect(409);
    });

    it('returns an issued receipt; allows re-issue afterwards; PosAPI failure keeps it issued', async () => {
      const invId = await newPostedInvoice(orgNoVat);
      const r = (await issue(A, { invoiceId: invId }).expect(201)).body as ReceiptDto;
      ctx.pos.failReturn = 'ТЕГ татгалзлаа';
      await A.post(`/ebarimt/receipts/${r.id}/return`).expect(502);
      expect((await getReceipt(r.id)).status).toBe('issued');
      ctx.pos.failReturn = null;
      await A.post(`/ebarimt/receipts/${r.id}/return`).set('x-test-role', 'viewer').expect(403);
      const ret = (await A.post(`/ebarimt/receipts/${r.id}/return`).expect(200)).body as ReceiptDto;
      expect(ret.status).toBe('returned');
      expect(ret.returnedAt).not.toBeNull();
      expect(ctx.pos.returned).toEqual([{ id: r.ddtd, date: '2026-03-15 10:00:00' }]);
      await A.post(`/ebarimt/receipts/${r.id}/return`).expect(409);
      const again = (await issue(A, { invoiceId: invId }).expect(201)).body as ReceiptDto;
      expect(again).toMatchObject({ status: 'issued' });
      expect(again.id).not.toBe(r.id);
    });
  });

  describe('list, status, send-data, isolation', () => {
    it('lists with filters and paginates', async () => {
      const all = (await A.get('/ebarimt/receipts?pageSize=2&page=1').set('x-test-role', 'viewer').expect(200)).body;
      expect(all.total).toBeGreaterThanOrEqual(5);
      expect(all.items).toHaveLength(2);
      const returned = (await A.get('/ebarimt/receipts?status=returned').expect(200)).body;
      expect(returned.items.every((x: ReceiptDto) => x.status === 'returned')).toBe(true);
      expect(returned.total).toBeGreaterThanOrEqual(1);
      const b2b = (await A.get('/ebarimt/receipts?type=B2B_RECEIPT').expect(200)).body;
      expect(b2b.items.every((x: ReceiptDto) => x.type === 'B2B_RECEIPT')).toBe(true);
      const bySearch = (await A.get(`/ebarimt/receipts?search=${encodeURIComponent('11223344556')}`).expect(200)).body;
      expect(bySearch.total).toBeGreaterThanOrEqual(1);
      await A.get('/ebarimt/receipts?status=bogus').expect(400);
    });

    it('status wraps /rest/info; send-data flushes; PosAPI down -> 502', async () => {
      const s = (await A.get('/ebarimt/status').set('x-test-role', 'viewer').expect(200)).body;
      expect(s).toMatchObject({ operatorName: 'Тест ХХК', leftLotteries: 42 });
      ctx.pos.failInfo = true;
      await A.get('/ebarimt/status').expect(502);
      await A.post('/ebarimt/send-data').set('x-test-role', 'viewer').expect(403);
      expect((await A.post('/ebarimt/send-data').expect(200)).body).toMatchObject({ success: true });
      expect(ctx.pos.sendDataCalls).toBe(1);
    });

    it('company B cannot see or touch company A receipts (RLS)', async () => {
      const id = (await A.get('/ebarimt/receipts?pageSize=1').expect(200)).body.items[0].id as string;
      await B.get(`/ebarimt/receipts/${id}`).expect(404);
      await B.post(`/ebarimt/receipts/${id}/return`).expect(404);
      await B.post(`/ebarimt/receipts/${id}/retry`).expect(404);
      expect((await B.get('/ebarimt/receipts').expect(200)).body.total).toBe(0);
      const invId = await newPostedInvoice(orgNoVat);
      await issue(B, { invoiceId: invId }).expect(409); // B-д e-barimt идэвхгүй
    });
  });

  describe('auto issue / auto return', () => {
    it('does not auto-issue unless autoIssue is on; invoice posting never fails', async () => {
      const invId = await newPostedInvoice(orgNoVat);
      expect((await A.get(`/ebarimt/receipts?sourceId=${invId}`).expect(200)).body.total).toBe(0);

      await A.put('/ebarimt/settings', { ...SETTINGS, autoIssue: true }).expect(200);
      const id2 = await newPostedInvoice(orgNoVat);
      const list = (await A.get(`/ebarimt/receipts?sourceId=${id2}`).expect(200)).body;
      expect(list.items).toHaveLength(1);
      expect(list.items[0]).toMatchObject({ status: 'issued', type: 'B2C_RECEIPT' });

      ctx.pos.failCreate = 'PosAPI унтарсан';
      const id3 = await newPostedInvoice(orgNoVat); // 200 — нэхэмжлэх батлагдана
      const failed = (await A.get(`/ebarimt/receipts?sourceId=${id3}`).expect(200)).body.items[0] as ReceiptDto;
      expect(failed).toMatchObject({ status: 'failed', error: 'PosAPI унтарсан' });
      expect((await A.get(`/invoicing/sales-invoices/${id3}`).expect(200)).body.status).toBe('posted');
      ctx.pos.failCreate = null;
      expect(((await A.post(`/ebarimt/receipts/${failed.id}/retry`).expect(200)).body as ReceiptDto).status).toBe('issued');
    });

    it('returns the receipt automatically when the sales invoice is cancelled', async () => {
      const invId = await newPostedInvoice(orgNoVat);
      const r = (await A.get(`/ebarimt/receipts?sourceId=${invId}`).expect(200)).body.items[0] as ReceiptDto;
      expect(r.status).toBe('issued');
      ctx.pos.returned = [];
      await A.post(`/invoicing/sales-invoices/${invId}/cancel`, { date: '2026-03-16' }).expect(200);
      expect((await getReceipt(r.id)).status).toBe('returned');
      expect(ctx.pos.returned).toEqual([{ id: r.ddtd, date: '2026-03-15 10:00:00' }]);
    });

    it('cancel still succeeds if the automatic return fails; receipt stays issued with error', async () => {
      const invId = await newPostedInvoice(orgNoVat);
      const r = (await A.get(`/ebarimt/receipts?sourceId=${invId}`).expect(200)).body.items[0] as ReceiptDto;
      ctx.pos.failReturn = 'ТЕГ татгалзлаа';
      await A.post(`/invoicing/sales-invoices/${invId}/cancel`, { date: '2026-03-16' }).expect(200);
      expect(await getReceipt(r.id)).toMatchObject({ status: 'issued', error: 'ТЕГ татгалзлаа' });
      ctx.pos.failReturn = null;
      expect(((await A.post(`/ebarimt/receipts/${r.id}/return`).expect(200)).body as ReceiptDto).status).toBe('returned');
    });
  });
});
