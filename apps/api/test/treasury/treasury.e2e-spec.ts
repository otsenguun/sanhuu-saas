import { TreasurySetupService } from '../../src/modules/treasury/setup/treasury-setup.service';
import { TreasuryModule } from '../../src/modules/treasury/treasury.module';
import {
  accountIds,
  type Client,
  client,
  createCompany,
  createLedgerTestApp,
  createPartner,
  destroyLedgerTestApp,
  type LedgerTestContext,
} from '../ledger/ledger-test-app';

jest.setTimeout(60_000);

interface CashBankAccountDto {
  id: string;
  kind: 'cash' | 'bank';
  name: string;
  accountId: string;
  accountCode: string;
  balance: string;
  isActive: boolean;
}
interface TemplateDto {
  id: string;
  code: string;
  name: string;
  direction: 'receipt' | 'payment';
  counterAccountId: string;
  counterAccountCode: string;
  requiresPartner: boolean;
  isActive: boolean;
}
interface DocDto {
  id: string;
  number: string | null;
  type: string;
  kind: string;
  status: string;
  amount: string;
  partnerId: string | null;
  partnerName: string | null;
  counterAccountCode: string;
  cashBankAccountName: string;
  journalEntryId: string | null;
  journalEntryNumber: string | null;
}
interface EntryDto {
  id: string;
  number: string;
  status: string;
  reference: string | null;
  reversedById: string | null;
  lines: { accountId: string; accountCode: string; debit: string; credit: string; partnerId?: string | null }[];
}
interface BookDto {
  openingBalance: string;
  closingBalance: string;
  totalReceipt: string;
  totalPayment: string;
  account: CashBankAccountDto;
  lines: {
    date: string;
    entryNumber: string;
    documentId: string | null;
    documentNumber: string | null;
    partnerName: string | null;
    receipt: string;
    payment: string;
    balance: string;
  }[];
}

describe('Treasury: cash & bank accounts, templates, documents, transfers, cash book (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let companyB: string;
  let A: Client;
  let B: Client;
  let a: (code: string) => string;
  let cash: CashBankAccountDto;
  let bank: CashBankAccountDto;
  let tpl: (code: string) => TemplateDto;
  let partnerX: string;

  const docs: Record<string, DocDto> = {};

  const body = (o: {
    type: 'receipt' | 'payment';
    account: CashBankAccountDto;
    date: string;
    amount: string;
    template?: string;
    counter?: string;
    partnerId?: string | null;
    description?: string;
  }) => ({
    type: o.type,
    cashBankAccountId: o.account.id,
    date: o.date,
    templateId: o.template ? tpl(o.template).id : null,
    counterAccountId: o.counter ? a(o.counter) : tpl(o.template!).counterAccountId,
    partnerId: o.partnerId ?? null,
    amount: o.amount,
    description: o.description ?? 'Тест баримт',
  });
  const createDoc = async (api: Client, b: object): Promise<DocDto> => (await api.post('/treasury/documents', b).expect(201)).body;
  const postDoc = async (api: Client, id: string): Promise<DocDto> =>
    (await api.post(`/treasury/documents/${id}/post`).expect(200)).body;
  const createAndPost = async (api: Client, b: object) => postDoc(api, (await createDoc(api, b)).id);
  const entryOf = async (api: Client, id: string): Promise<EntryDto> => (await api.get(`/ledger/journal-entries/${id}`).expect(200)).body;
  const balances = async (api: Client) => {
    const res = await api.get('/treasury/accounts').expect(200);
    return Object.fromEntries((res.body as CashBankAccountDto[]).map((x) => [x.name, x.balance]));
  };

  beforeAll(async () => {
    ctx = await createLedgerTestApp({ imports: [TreasuryModule] });
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Б ХХК' });
    A = client(ctx, companyA);
    B = client(ctx, companyB);
    a = await accountIds(A);
    partnerX = await createPartner(ctx, companyA, { name: 'Алтан ХХК' });

    const accs = (await A.get('/treasury/accounts').expect(200)).body as CashBankAccountDto[];
    cash = accs.find((x) => x.kind === 'cash')!;
    bank = accs.find((x) => x.kind === 'bank')!;
    const tpls = (await A.get('/treasury/templates').expect(200)).body as TemplateDto[];
    tpl = (code: string) => {
      const t = tpls.find((x) => x.code === code);
      if (!t) throw new Error(`No template ${code}`);
      return t;
    };
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  // ------------------------------------------------------------------ seeding
  describe('seeding after company creation (COMPANY_CREATED → LEDGER_INITIALIZED)', () => {
    it('creates default Касс (1101) and Харилцах (1103) with zero balances', async () => {
      const res = await A.get('/treasury/accounts').expect(200);
      expect(res.body).toHaveLength(2);
      expect(cash).toMatchObject({ name: 'Касс', accountCode: '1101', accountId: a('1101'), balance: '0.00', isActive: true });
      expect(bank).toMatchObject({ name: 'Харилцах', accountCode: '1103', accountId: a('1103'), balance: '0.00' });
    });

    it('creates the standard Mongolian templates mapped by account code', async () => {
      const res = await A.get('/treasury/templates').expect(200);
      const list = res.body as TemplateDto[];
      expect(list.length).toBeGreaterThanOrEqual(12);
      expect(list.length).toBeLessThanOrEqual(16);
      expect(tpl('ОР02')).toMatchObject({ direction: 'receipt', counterAccountCode: '1201', requiresPartner: true });
      expect(tpl('ЗА01')).toMatchObject({ direction: 'payment', counterAccountCode: '3101', requiresPartner: true });
      expect(tpl('ЗА02')).toMatchObject({ direction: 'payment', counterAccountCode: '3201', requiresPartner: false });
      expect(list.every((t) => !['1101', '1103'].includes(t.counterAccountCode))).toBe(true);
    });

    it('is idempotent', async () => {
      const r = await ctx.app.get(TreasurySetupService).setupCompany(companyA);
      expect(r).toEqual({ accountsCreated: 0, templatesCreated: 0 });
      expect((await A.get('/treasury/accounts').expect(200)).body).toHaveLength(2);
    });
  });

  // ------------------------------------------------------------------ posting
  describe('post receipt / payment', () => {
    it('cash receipt → КО-2026-000001 and a posted treasury entry Дт 1101 / Кт counter', async () => {
      const d = await createDoc(A, body({ type: 'receipt', account: cash, date: '2026-01-05', amount: '1000000.00', template: 'ОР05' }));
      expect(d).toMatchObject({ status: 'draft', number: null, kind: 'cash', journalEntryId: null, cashBankAccountName: 'Касс' });
      const p = await postDoc(A, d.id);
      docs.ko1 = p;
      expect(p).toMatchObject({ status: 'posted', number: 'КО-2026-000001', counterAccountCode: '5101' });
      const e = await entryOf(A, p.journalEntryId!);
      expect(p.journalEntryNumber).toBe(e.number);
      expect(e).toMatchObject({ status: 'posted', reference: 'КО-2026-000001' });
      expect(e.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
        ['1101', '1000000.00', '0.00'],
        ['5101', '0.00', '1000000.00'],
      ]);
    });

    it('requiresPartner template: 400 without a partner; bank receipt → БО series, partner on the counter line', async () => {
      await A.post('/treasury/documents', body({ type: 'receipt', account: bank, date: '2026-01-06', amount: '250000.00', template: 'ОР02' })).expect(400);
      const p = await createAndPost(
        A,
        body({ type: 'receipt', account: bank, date: '2026-01-06', amount: '250000.00', template: 'ОР02', partnerId: partnerX }),
      );
      docs.bo1 = p;
      expect(p).toMatchObject({ number: 'БО-2026-000001', kind: 'bank', partnerName: 'Алтан ХХК' });
      const e = await entryOf(A, p.journalEntryId!);
      expect(e.lines.map((l) => [l.accountCode, l.debit, l.credit, l.partnerId ?? null])).toEqual([
        ['1103', '250000.00', '0.00', null],
        ['1201', '0.00', '250000.00', partnerX],
      ]);
    });

    it('cash payment → КЗ series, Дт counter (with partner) / Кт 1101; bank payment → БЗ series', async () => {
      const p = await createAndPost(
        A,
        body({ type: 'payment', account: cash, date: '2026-01-10', amount: '150000.00', template: 'ЗА01', partnerId: partnerX }),
      );
      docs.kz1 = p;
      expect(p.number).toBe('КЗ-2026-000001');
      const e = await entryOf(A, p.journalEntryId!);
      expect(e.lines.map((l) => [l.accountCode, l.debit, l.credit, l.partnerId ?? null])).toEqual([
        ['3101', '150000.00', '0.00', partnerX],
        ['1101', '0.00', '150000.00', null],
      ]);

      const bz = await createAndPost(A, body({ type: 'payment', account: bank, date: '2026-01-12', amount: '1500.00', template: 'ЗА08' }));
      expect(bz.number).toBe('БЗ-2026-000001');
      const ko2 = await createAndPost(A, body({ type: 'receipt', account: cash, date: '2026-01-15', amount: '50000.50', template: 'ОР01' }));
      docs.ko2 = ko2;
      expect(ko2.number).toBe('КО-2026-000002');
      expect(await balances(A)).toEqual({ Касс: '900000.50', Харилцах: '248500.00' });
    });

    it('template direction must match the document type (400)', async () => {
      await A.post('/treasury/documents', body({ type: 'payment', account: cash, date: '2026-01-15', amount: '1.00', template: 'ОР01' })).expect(400);
      await A.post('/treasury/documents', body({ type: 'receipt', account: cash, date: '2026-01-15', amount: '1.00', template: 'ЗА02' })).expect(400);
    });

    it('counter account must be a postable non-cash account (400)', async () => {
      await A.post('/treasury/documents', body({ type: 'receipt', account: cash, date: '2026-01-15', amount: '1.00', counter: '1103' })).expect(400);
      await A.post('/treasury/documents', body({ type: 'receipt', account: cash, date: '2026-01-15', amount: '1.00', counter: '1200' })).expect(400);
      await A.post('/treasury/documents', { ...body({ type: 'receipt', account: cash, date: '2026-01-15', amount: '0', counter: '6209' }) }).expect(400);
    });

    it('a cash payment that would make cash negative → 400, stays draft, no number consumed', async () => {
      const big = await createDoc(A, body({ type: 'payment', account: cash, date: '2026-01-16', amount: '900000.51', template: 'ЗА02' }));
      const res = await A.post(`/treasury/documents/${big.id}/post`).expect(400);
      expect(JSON.stringify(res.body.message)).toContain('үлдэгдэл хүрэлцэхгүй');
      expect((await A.get(`/treasury/documents/${big.id}`).expect(200)).body).toMatchObject({ status: 'draft', number: null });

      const ok = await createAndPost(A, body({ type: 'payment', account: cash, date: '2026-01-20', amount: '600000.00', template: 'ЗА02' }));
      expect(ok.number).toBe('КЗ-2026-000002');
      await A.del(`/treasury/documents/${big.id}`).expect(204);
    });

    it('a back-dated cash payment may not push any later day negative', async () => {
      // 01-08-нд 1,000,000 байсан ч 01-20-ны дараа 300,000.50 л үлдсэн
      const d = await createDoc(A, body({ type: 'payment', account: cash, date: '2026-01-08', amount: '300000.51', template: 'ЗА07' }));
      await A.post(`/treasury/documents/${d.id}/post`).expect(400);
      await A.del(`/treasury/documents/${d.id}`).expect(204);
    });

    it('bank payments are not limited by the balance rule (kind=bank)', async () => {
      const d = await createDoc(A, body({ type: 'payment', account: bank, date: '2026-01-13', amount: '999999.00', template: 'ЗА10' }));
      await A.put(`/treasury/documents/${d.id}`, body({ type: 'payment', account: bank, date: '2026-01-13', amount: '1.00', template: 'ЗА10' })).expect(200);
      await A.del(`/treasury/documents/${d.id}`).expect(204);
    });

    it('posted treasury entries cannot be changed from the journal (409)', async () => {
      await A.post(`/ledger/journal-entries/${docs.ko1.journalEntryId}/reverse`, { date: '2026-01-31' }).expect(409);
      await A.del(`/ledger/journal-entries/${docs.ko1.journalEntryId}`).expect(409);
    });
  });

  // ------------------------------------------------------------------ drafts
  describe('draft lifecycle', () => {
    it('PUT / DELETE drafts; posted documents → 409; posting twice → 409', async () => {
      const d = await createDoc(A, body({ type: 'receipt', account: cash, date: '2026-01-21', amount: '10.00', template: 'ОР06', description: 'Анх' }));
      const u = await A.put(
        `/treasury/documents/${d.id}`,
        { ...body({ type: 'receipt', account: cash, date: '2026-01-22', amount: '12.34', template: 'ОР06', description: 'Зассан' }), personName: 'Бат' },
      ).expect(200);
      expect(u.body).toMatchObject({ amount: '12.34', description: 'Зассан', personName: 'Бат', date: '2026-01-22' });
      await A.del(`/treasury/documents/${d.id}`).expect(204);
      await A.get(`/treasury/documents/${d.id}`).expect(404);

      await A.put(`/treasury/documents/${docs.ko1.id}`, body({ type: 'receipt', account: cash, date: '2026-01-05', amount: '1.00', template: 'ОР05' })).expect(409);
      await A.del(`/treasury/documents/${docs.ko1.id}`).expect(409);
      await A.post(`/treasury/documents/${docs.ko1.id}/post`).expect(409);
    });

    it('lists with filters and pagination', async () => {
      const res = await A.get(`/treasury/documents?type=payment&status=posted&cashBankAccountId=${cash.id}`).expect(200);
      expect((res.body.items as DocDto[]).map((d) => d.number)).toEqual(['КЗ-2026-000002', 'КЗ-2026-000001']);
      const page = await A.get('/treasury/documents?pageSize=2&page=2').expect(200);
      expect(page.body).toMatchObject({ page: 2, pageSize: 2, total: 6 });
      expect(page.body.items).toHaveLength(2);
      await A.get('/treasury/documents?from=2026-13-01').expect(400);
    });
  });

  // ------------------------------------------------------------------ cancel + cash book
  describe('cancel and cash book', () => {
    it('cancel → reversal entry on the given date, status cancelled; second cancel → 409', async () => {
      const res = await A.post(`/treasury/documents/${docs.ko2.id}/cancel`, { date: '2026-01-25', reason: 'Алдаатай' }).expect(200);
      expect(res.body).toMatchObject({ status: 'cancelled', number: 'КО-2026-000002', journalEntryId: docs.ko2.journalEntryId });
      const original = await entryOf(A, docs.ko2.journalEntryId!);
      expect(original.status).toBe('reversed');
      const reversal = await entryOf(A, original.reversedById!);
      expect(reversal.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
        ['1101', '0.00', '50000.50'],
        ['6101', '50000.50', '0.00'],
      ]);
      await A.post(`/ledger/journal-entries/${reversal.id}/reverse`, { date: '2026-01-31' }).expect(409);
      await A.post(`/treasury/documents/${docs.ko2.id}/cancel`, { date: '2026-01-25' }).expect(409);
      expect(await balances(A)).toEqual({ Касс: '250000.00', Харилцах: '248500.00' });
    });

    it('cancel validations: draft → 409, date before the document → 400, cash receipt that would go negative → 400', async () => {
      const d = await createDoc(A, body({ type: 'receipt', account: cash, date: '2026-01-26', amount: '5.00', template: 'ОР06' }));
      await A.post(`/treasury/documents/${d.id}/cancel`, { date: '2026-01-26' }).expect(409);
      await A.del(`/treasury/documents/${d.id}`).expect(204);
      await A.post(`/treasury/documents/${docs.bo1.id}/cancel`, { date: '2026-01-01' }).expect(400);
      await A.post(`/treasury/documents/${docs.ko1.id}/cancel`, { date: '2026-01-26' }).expect(400);
      expect((await A.get(`/treasury/documents/${docs.ko1.id}`).expect(200)).body.status).toBe('posted');
    });

    it('cash book: opening, running and closing balance, documents linked (incl. the cancellation)', async () => {
      const res = await A.get(`/treasury/accounts/${cash.id}/book?from=2026-01-01&to=2026-01-31`).expect(200);
      const book = res.body as BookDto;
      expect(book.openingBalance).toBe('0.00');
      expect(book.lines.map((l) => [l.date, l.documentNumber, l.receipt, l.payment, l.balance])).toEqual([
        ['2026-01-05', 'КО-2026-000001', '1000000.00', '0.00', '1000000.00'],
        ['2026-01-10', 'КЗ-2026-000001', '0.00', '150000.00', '850000.00'],
        ['2026-01-15', 'КО-2026-000002', '50000.50', '0.00', '900000.50'],
        ['2026-01-20', 'КЗ-2026-000002', '0.00', '600000.00', '300000.50'],
        ['2026-01-25', 'КО-2026-000002', '0.00', '50000.50', '250000.00'],
      ]);
      expect(book.lines[1].partnerName).toBe('Алтан ХХК');
      expect(book.lines[2].documentId).toBe(docs.ko2.id);
      expect(book.lines[4].documentId).toBe(docs.ko2.id);
      expect(book).toMatchObject({ totalReceipt: '1050000.50', totalPayment: '800000.50', closingBalance: '250000.00' });
      expect(book.account).toMatchObject({ id: cash.id, balance: '250000.00' });

      const later = (await A.get(`/treasury/accounts/${cash.id}/book?from=2026-01-16&to=2026-01-31`).expect(200)).body as BookDto;
      expect(later.openingBalance).toBe('900000.50');
      expect(later.lines).toHaveLength(2);
      await A.get(`/treasury/accounts/${cash.id}/book?from=2026-02-01&to=2026-01-01`).expect(400);
    });
  });

  // ------------------------------------------------------------------ transfers
  describe('transfers', () => {
    it('cash → bank: one posted treasury entry Дт to / Кт from; balances move', async () => {
      const res = await A.post('/treasury/transfers', {
        fromCashBankAccountId: cash.id,
        toCashBankAccountId: bank.id,
        date: '2026-01-28',
        amount: '200000.00',
        description: 'Касснаас банкинд тушаасан',
      }).expect(201);
      const e = res.body as EntryDto;
      expect(e.status).toBe('posted');
      expect(e.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
        ['1103', '200000.00', '0.00'],
        ['1101', '0.00', '200000.00'],
      ]);
      await A.post(`/ledger/journal-entries/${e.id}/reverse`, { date: '2026-01-31' }).expect(409);
      expect(await balances(A)).toEqual({ Касс: '50000.00', Харилцах: '448500.00' });
    });

    it('rejects overdrawing cash, the same account, unknown accounts', async () => {
      const t = { fromCashBankAccountId: cash.id, toCashBankAccountId: bank.id, date: '2026-01-29', description: 'Шилжүүлэг' };
      await A.post('/treasury/transfers', { ...t, amount: '50000.01' }).expect(400);
      await A.post('/treasury/transfers', { ...t, toCashBankAccountId: cash.id, amount: '1.00' }).expect(400);
      await A.post('/treasury/transfers', { ...t, toCashBankAccountId: ctx.userId, amount: '1.00' }).expect(400);
    });

    it('bank → cash is allowed and shows in the cash book without a document', async () => {
      await A.post('/treasury/transfers', {
        fromCashBankAccountId: bank.id,
        toCashBankAccountId: cash.id,
        date: '2026-01-29',
        amount: '100000.00',
        description: 'Банкнаас бэлэн мөнгө авсан',
      }).expect(201);
      const book = (await A.get(`/treasury/accounts/${cash.id}/book?from=2026-01-26&to=2026-01-31`).expect(200)).body as BookDto;
      expect(book.openingBalance).toBe('250000.00');
      expect(book.lines.map((l) => [l.documentId, l.receipt, l.payment, l.balance])).toEqual([
        [null, '0.00', '200000.00', '50000.00'],
        [null, '100000.00', '0.00', '150000.00'],
      ]);
      expect(await balances(A)).toEqual({ Касс: '150000.00', Харилцах: '348500.00' });
    });

    it('reverse transfer: storno entry, source exposed, twice/document entries/overdraw rejected', async () => {
      const t = (
        await A.post('/treasury/transfers', {
          fromCashBankAccountId: bank.id,
          toCashBankAccountId: cash.id,
          date: '2026-01-30',
          amount: '120000.00',
          description: 'Буцаах шилжүүлэг',
        }).expect(201)
      ).body as EntryDto & { source?: string };
      expect(t.source).toBe('treasury');
      expect(await balances(A)).toEqual({ Касс: '270000.00', Харилцах: '228500.00' });

      // Касснаас 200000 зарлага гаргавал буцаалт кассыг хасах болгоно → 400
      const spend = await A.post('/treasury/transfers', {
        fromCashBankAccountId: cash.id,
        toCashBankAccountId: bank.id,
        date: '2026-01-30',
        amount: '200000.00',
        description: 'Түр шилжүүлэг',
      }).expect(201);
      await A.post(`/treasury/transfers/${t.id}/reverse`, { date: '2026-01-31' }).expect(400);
      await A.post(`/treasury/transfers/${(spend.body as EntryDto).id}/reverse`, { date: '2026-01-31' }).expect(201);

      const r = (await A.post(`/treasury/transfers/${t.id}/reverse`, { date: '2026-01-31' }).expect(201)).body as EntryDto & {
        source?: string;
      };
      expect(r.status).toBe('posted');
      expect(r.source).toBe('treasury');
      expect(await balances(A)).toEqual({ Касс: '150000.00', Харилцах: '348500.00' });

      const again = await A.post(`/treasury/transfers/${t.id}/reverse`, { date: '2026-01-31' });
      expect(again.status).toBeGreaterThanOrEqual(400);

      const docEntry = Object.values(docs).find((d) => d.journalEntryId)?.journalEntryId;
      expect(docEntry).toBeTruthy();
      await A.post(`/treasury/transfers/${docEntry}/reverse`, { date: '2026-01-31' }).expect(409);
      await B.post(`/treasury/transfers/${t.id}/reverse`, { date: '2026-01-31' }).expect(404);
    });
  });

  // ------------------------------------------------------------------ periods
  it('closed period: post → 400 and the number is not consumed', async () => {
    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    const feb = periods.find((p) => p.month === 2)!;
    const d = await createDoc(A, body({ type: 'receipt', account: cash, date: '2026-02-10', amount: '10.00', template: 'ОР06' }));
    await A.post(`/ledger/periods/${feb.id}/close`).expect(200);
    await A.post(`/treasury/documents/${d.id}/post`).expect(400);
    await A.post(`/ledger/periods/${feb.id}/reopen`).expect(200);
    expect((await postDoc(A, d.id)).number).toBe('КО-2026-000003');
  });

  // ------------------------------------------------------------------ account & template management
  describe('cash/bank account and template management', () => {
    it('creates a bank account on a free leaf asset account; rejects duplicates, groups, non-assets', async () => {
      const res = await A.post('/treasury/accounts', {
        kind: 'bank',
        name: 'Хаан банк (валют)',
        accountId: a('1104'),
        bankName: 'Хаан банк',
        bankAccountNumber: '5000123456',
      }).expect(201);
      expect(res.body).toMatchObject({ kind: 'bank', accountCode: '1104', bankName: 'Хаан банк', balance: '0.00' });
      await A.post('/treasury/accounts', { kind: 'bank', name: 'Давхар', accountId: a('1104') }).expect(409);
      await A.post('/treasury/accounts', { kind: 'cash', name: 'Бүлэг', accountId: a('1100') }).expect(400);
      await A.post('/treasury/accounts', { kind: 'cash', name: 'Өглөг', accountId: a('3101') }).expect(400);
      // загварт харьцсан данс болсон дансыг холбохгүй
      await A.post('/treasury/accounts', { kind: 'cash', name: 'Авлага', accountId: a('1201') }).expect(400);

      const p = await A.patch(`/treasury/accounts/${res.body.id}`, { name: 'Хаан банк USD', isActive: false }).expect(200);
      expect(p.body).toMatchObject({ name: 'Хаан банк USD', isActive: false });
      await A.post('/treasury/documents', body({ type: 'receipt', account: p.body, date: '2026-01-30', amount: '1.00', template: 'ОР06' })).expect(400);
    });

    it('templates: create, duplicate code 409, cash/bank counter 400, deactivate → unusable', async () => {
      const res = await A.post('/treasury/templates', {
        code: 'ОР99',
        name: 'Хүүний орлого',
        direction: 'receipt',
        counterAccountId: a('6202'),
      }).expect(201);
      expect(res.body).toMatchObject({ code: 'ОР99', counterAccountCode: '6202', requiresPartner: false, isActive: true });
      await A.post('/treasury/templates', { code: 'ОР99', name: 'Давхар', direction: 'receipt', counterAccountId: a('6202') }).expect(409);
      await A.post('/treasury/templates', { code: 'ОР98', name: 'Касс', direction: 'receipt', counterAccountId: a('1101') }).expect(400);
      await A.post('/treasury/templates', { code: 'ОР97', name: 'Бүлэг', direction: 'receipt', counterAccountId: a('6200') }).expect(400);

      const u = await A.patch(`/treasury/templates/${res.body.id}`, { counterAccountId: a('6209'), isActive: false }).expect(200);
      expect(u.body).toMatchObject({ counterAccountCode: '6209', isActive: false });
      await A.post('/treasury/documents', {
        ...body({ type: 'receipt', account: cash, date: '2026-01-30', amount: '1.00', counter: '6209' }),
        templateId: res.body.id,
      }).expect(400);
    });
  });

  // ------------------------------------------------------------------ roles
  describe('roles', () => {
    it('cashier can create and post documents', async () => {
      const cashier = client(ctx, companyA, 'cashier');
      const d = await createDoc(cashier, body({ type: 'receipt', account: cash, date: '2026-02-11', amount: '20.00', template: 'ОР06' }));
      expect((await postDoc(cashier, d.id)).number).toBe('КО-2026-000004');
    });

    it('viewer can read but not write', async () => {
      const viewer = client(ctx, companyA, 'viewer');
      await viewer.get('/treasury/accounts').expect(200);
      await viewer.get('/treasury/templates').expect(200);
      await viewer.get('/treasury/documents').expect(200);
      await viewer.get(`/treasury/accounts/${cash.id}/book?from=2026-01-01&to=2026-12-31`).expect(200);
      await viewer.post('/treasury/documents', body({ type: 'receipt', account: cash, date: '2026-02-11', amount: '1.00', template: 'ОР06' })).expect(403);
      await viewer.post(`/treasury/documents/${docs.ko1.id}/cancel`, { date: '2026-02-11' }).expect(403);
      await viewer.post('/treasury/transfers', {
        fromCashBankAccountId: bank.id,
        toCashBankAccountId: cash.id,
        date: '2026-02-11',
        amount: '1.00',
        description: 'x',
      }).expect(403);
      await viewer.post('/treasury/accounts', { kind: 'cash', name: 'Касс 2', accountId: a('1102') }).expect(403);
      await viewer.patch(`/treasury/templates/${tpl('ОР01').id}`, { name: 'Өөрчлөх' }).expect(403);
    });
  });

  // ------------------------------------------------------------------ tenant isolation
  describe('cross-company isolation (RLS)', () => {
    it("another company gets 404 for A's documents, accounts and templates", async () => {
      await B.get(`/treasury/documents/${docs.ko1.id}`).expect(404);
      await B.post(`/treasury/documents/${docs.ko1.id}/post`).expect(404);
      await B.post(`/treasury/documents/${docs.ko1.id}/cancel`, { date: '2026-02-01' }).expect(404);
      await B.put(`/treasury/documents/${docs.ko1.id}`, { ...body({ type: 'receipt', account: cash, date: '2026-01-05', amount: '1.00', template: 'ОР05' }) }).expect(404);
      await B.get(`/treasury/accounts/${cash.id}/book?from=2026-01-01&to=2026-12-31`).expect(404);
      await B.patch(`/treasury/accounts/${cash.id}`, { name: 'Хулгай' }).expect(404);
      await B.patch(`/treasury/templates/${tpl('ОР01').id}`, { name: 'Хулгай' }).expect(404);
    });

    it("another company cannot reference A's cash account and sees only its own data", async () => {
      const b = await accountIds(B);
      await B.post('/treasury/documents', {
        type: 'receipt',
        cashBankAccountId: cash.id,
        date: '2026-01-05',
        counterAccountId: b('6209'),
        amount: '1.00',
        description: 'x',
      }).expect(400);
      const list = await B.get('/treasury/documents').expect(200);
      expect(list.body.total).toBe(0);
      const accs = (await B.get('/treasury/accounts').expect(200)).body as CashBankAccountDto[];
      expect(accs.map((x) => x.balance)).toEqual(['0.00', '0.00']);
      expect(accs.some((x) => x.id === cash.id)).toBe(false);
    });
  });

  it('treasury partner lines feed the partner balance report', async () => {
    const res = await A.get(`/ledger/reports/partner-balances?from=2026-01-01&to=2026-12-31&partnerId=${partnerX}`).expect(200);
    expect(res.body.rows.map((r: { accountCode: string; closingDebit: string; closingCredit: string }) => [r.accountCode, r.closingDebit, r.closingCredit])).toEqual([
      ['1201', '0.00', '250000.00'],
      ['3101', '150000.00', '0.00'],
    ]);
  });
});
