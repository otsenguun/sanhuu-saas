import { sql } from 'drizzle-orm';
import { LedgerSetupService, getStandardChart } from '../../src/modules/ledger/setup/ledger-setup.service';
import {
  type AccountDto,
  accountIds,
  type Client,
  client,
  createCompany,
  createLedgerTestApp,
  destroyLedgerTestApp,
  type LedgerTestContext,
  line,
} from './ledger-test-app';

jest.setTimeout(60_000);

interface PeriodDto {
  id: string;
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  status: 'open' | 'closed';
}

describe('Ledger: setup, accounts, journal, periods, isolation (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let companyB: string;
  let A: Client;
  let B: Client;
  let a: (code: string) => string;
  let b: (code: string) => string;

  const entry = (date: string, lines: object[], description = 'Тест бичилт', reference?: string) => ({
    date,
    description,
    ...(reference ? { reference } : {}),
    lines,
  });
  /** Касс Дт / Хувьцаат капитал Кт */
  const simpleEntry = (date: string, amount: string, ids = () => a) =>
    entry(date, [line(ids()('1101'), amount, '0'), line(ids()('5101'), '0', amount)]);

  const createDraft = async (api: Client, body: object) => {
    const res = await api.post('/ledger/journal-entries', body).expect(201);
    return res.body as { id: string; status: string; number: string | null };
  };
  const createAndPost = async (api: Client, body: object) => {
    const d = await createDraft(api, body);
    const res = await api.post(`/ledger/journal-entries/${d.id}/post`).expect(200);
    return res.body as { id: string; number: string; status: string };
  };
  const periodOf = async (api: Client, year: number, month: number) => {
    const res = await api.get(`/ledger/periods?year=${year}`).expect(200);
    return (res.body as PeriodDto[]).find((p) => p.month === month)!;
  };

  beforeAll(async () => {
    ctx = await createLedgerTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 7, name: 'Б ХХК' });
    A = client(ctx, companyA);
    B = client(ctx, companyB);
    a = await accountIds(A);
    b = await accountIds(B);
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  // ------------------------------------------------------------------ COMPANY_CREATED seeding
  describe('company.created seeding', () => {
    it('seeds the Mongolian standard chart of accounts', async () => {
      const res = await A.get('/ledger/accounts').expect(200);
      const accounts = res.body as AccountDto[];
      expect(accounts).toHaveLength(getStandardChart().length);
      expect(accounts.map((x) => x.code)).toEqual([...accounts.map((x) => x.code)].sort());

      const byCode = new Map(accounts.map((x) => [x.code, x]));
      expect(byCode.get('1000')).toMatchObject({ name: 'Эргэлтийн хөрөнгө', isGroup: true, parentId: null, type: 'asset' });
      expect(byCode.get('1101')).toMatchObject({
        name: 'Касс (төгрөг)',
        isGroup: false,
        isActive: true,
        normalBalance: 'debit',
        parentId: byCode.get('1100')!.id,
      });
      expect(byCode.get('2201')).toMatchObject({ type: 'asset', normalBalance: 'credit' });
      expect(byCode.get('3202')).toMatchObject({ name: 'НДШ-ийн өглөг', type: 'liability', normalBalance: 'credit' });
    });

    it('creates 12 open monthly periods for a calendar fiscal year', async () => {
      const res = await A.get('/ledger/periods?year=2026').expect(200);
      const periods = res.body as PeriodDto[];
      expect(periods).toHaveLength(12);
      expect(periods.every((p) => p.status === 'open' && p.year === 2026)).toBe(true);
      expect(periods[0]).toMatchObject({ month: 1, startDate: '2026-01-01', endDate: '2026-01-31' });
      expect(periods[1]).toMatchObject({ month: 2, endDate: '2026-02-28' });
      expect(periods[11]).toMatchObject({ month: 12, startDate: '2026-12-01', endDate: '2026-12-31' });
    });

    it('crosses calendar years when the fiscal year starts mid-year', async () => {
      const all = (await B.get('/ledger/periods').expect(200)).body as PeriodDto[];
      expect(all.map((p) => `${p.year}-${p.month}`)).toEqual([
        '2026-7', '2026-8', '2026-9', '2026-10', '2026-11', '2026-12',
        '2027-1', '2027-2', '2027-3', '2027-4', '2027-5', '2027-6',
      ]);
      expect(((await B.get('/ledger/periods?year=2027').expect(200)).body as PeriodDto[]).length).toBe(6);
      await B.get('/ledger/periods?year=abc').expect(400);
    });

    it('is idempotent (re-emitting or re-running setup creates nothing new)', async () => {
      await ctx.events.emitAsync('company.created', {
        companyId: companyA,
        createdByUserId: ctx.userId,
        startYear: 2026,
        fiscalYearStartMonth: 1,
      });
      const result = await ctx.app.get(LedgerSetupService).setupCompany(companyA, 2026, 1);
      expect(result).toEqual({ accountsCreated: 0, periodsCreated: 0 });
      expect(((await A.get('/ledger/accounts').expect(200)).body as AccountDto[]).length).toBe(getStandardChart().length);
      expect(((await A.get('/ledger/periods').expect(200)).body as PeriodDto[]).length).toBe(12);
    });
  });

  // ------------------------------------------------------------------ accounts
  describe('accounts', () => {
    it('creates a leaf account under a group with default normal balance', async () => {
      const res = await A.post('/ledger/accounts', { code: '1107', name: 'Хаан банк — харилцах', type: 'asset', parentId: a('1100') }).expect(201);
      expect(res.body).toMatchObject({ code: '1107', normalBalance: 'debit', isGroup: false, isActive: true, parentId: a('1100') });
      const liab = await A.post('/ledger/accounts', { code: '3109', name: 'Түр өглөг', type: 'liability', parentId: a('3100') }).expect(201);
      expect(liab.body.normalBalance).toBe('credit');
    });

    it('rejects duplicate codes, leaf parents, parents of another type, bad codes', async () => {
      await A.post('/ledger/accounts', { code: '1101', name: 'Давхар', type: 'asset' }).expect(409);
      await A.post('/ledger/accounts', { code: '1108', name: 'Буруу эцэг', type: 'asset', parentId: a('1101') }).expect(400);
      await A.post('/ledger/accounts', { code: '1109', name: 'Өөр төрөл', type: 'expense', parentId: a('1100') }).expect(400);
      await A.post('/ledger/accounts', { code: 'AB1', name: 'Үсэгтэй код', type: 'asset' }).expect(400);
      // Өөр компанийн эцэг данс
      await A.post('/ledger/accounts', { code: '1110', name: 'Б-ийн эцэг', type: 'asset', parentId: b('1100') }).expect(400);
    });

    it('updates name/active/parent but never the type; prevents cycles', async () => {
      const created = await A.post('/ledger/accounts', { code: '1190', name: 'Дэд бүлэг', type: 'asset', parentId: a('1100'), isGroup: true }).expect(201);
      const res = await A.patch(`/ledger/accounts/${a('1105')}`, { name: 'Замд яваа мөнгө', type: 'expense' }).expect(200);
      expect(res.body).toMatchObject({ name: 'Замд яваа мөнгө', type: 'asset' });
      await A.patch(`/ledger/accounts/${a('1105')}`, { parentId: created.body.id }).expect(200);
      await A.patch(`/ledger/accounts/${a('1100')}`, { parentId: created.body.id }).expect(400); // өөрийн үр удам руу
      await A.patch(`/ledger/accounts/${a('1100')}`, { parentId: a('1100') }).expect(400);
      await A.patch(`/ledger/accounts/${a('1105')}`, { parentId: a('7300') }).expect(400); // өөр төрөл
      await A.patch(`/ledger/accounts/${a('1105')}`, { parentId: a('1100') }).expect(200);
    });

    it('viewer cannot create accounts', async () => {
      await client(ctx, companyA, 'viewer').post('/ledger/accounts', { code: '1111', name: 'Харагч', type: 'asset' }).expect(403);
    });
  });

  // ------------------------------------------------------------------ journal validation
  describe('journal entry validation', () => {
    it('rejects an unbalanced entry', async () => {
      const res = await A.post(
        '/ledger/journal-entries',
        entry('2026-01-10', [line(a('1101'), '100.00', '0'), line(a('5101'), '0', '99.99')]),
      ).expect(400);
      expect(JSON.stringify(res.body.message)).toContain('тэнцүү');
    });

    it('rejects lines with both debit and credit, or a single line', async () => {
      await A.post('/ledger/journal-entries', entry('2026-01-10', [line(a('1101'), '10', '10'), line(a('5101'), '0', '0')])).expect(400);
      await A.post('/ledger/journal-entries', entry('2026-01-10', [line(a('1101'), '10', '0')])).expect(400);
    });

    it('rejects a group account', async () => {
      const res = await A.post(
        '/ledger/journal-entries',
        entry('2026-01-10', [line(a('1100'), '100.00', '0'), line(a('5101'), '0', '100.00')]),
      ).expect(400);
      expect(JSON.stringify(res.body.message)).toContain('бүлэг данс');
    });

    it("rejects another company's account", async () => {
      await A.post('/ledger/journal-entries', entry('2026-01-10', [line(b('1101'), '5', '0'), line(a('5101'), '0', '5')])).expect(400);
    });

    it('rejects an inactive account (draft and post)', async () => {
      const acc = await A.post('/ledger/accounts', { code: '1112', name: 'Хаагдах данс', type: 'asset', parentId: a('1100') }).expect(201);
      const draft = await createDraft(A, entry('2026-01-11', [line(acc.body.id, '5', '0'), line(a('5101'), '0', '5')]));
      await A.patch(`/ledger/accounts/${acc.body.id}`, { isActive: false }).expect(200);
      await A.post(`/ledger/journal-entries/${draft.id}/post`).expect(400);
      await A.post('/ledger/journal-entries', entry('2026-01-11', [line(acc.body.id, '5', '0'), line(a('5101'), '0', '5')])).expect(400);
      await A.del(`/ledger/journal-entries/${draft.id}`).expect(204);
    });

    it('rejects impossible dates', async () => {
      await A.post('/ledger/journal-entries', simpleEntry('2026-02-30', '1.00')).expect(400);
    });

    it('re-validates balance with decimal.js at post time', async () => {
      const d = await createDraft(A, simpleEntry('2026-01-12', '100.00'));
      // DB-д шууд эвдэж (ж: өөр процесс) батлахад дахин шалгаж байгааг баталгаажуулна
      await ctx.db.withTenant(companyA, (tx) =>
        tx.execute(sql`update ledger.journal_lines set credit = '99.99' where entry_id = ${d.id} and credit > 0`),
      );
      const res = await A.post(`/ledger/journal-entries/${d.id}/post`).expect(400);
      expect(JSON.stringify(res.body.message)).toContain('тэнцэхгүй');
      await A.del(`/ledger/journal-entries/${d.id}`).expect(204);
    });

    it('enforces line amount rules in the database too', async () => {
      const d = await createDraft(A, simpleEntry('2026-01-12', '1.00'));
      const exec = (q: ReturnType<typeof sql>) => ctx.db.withTenant(companyA, (tx) => tx.execute(q));
      await expect(exec(sql`update ledger.journal_lines set debit = '1', credit = '1' where entry_id = ${d.id}`)).rejects.toThrow();
      await expect(exec(sql`update ledger.journal_lines set debit = '-1' where entry_id = ${d.id} and debit > 0`)).rejects.toThrow();
      await A.del(`/ledger/journal-entries/${d.id}`).expect(204);
    });
  });

  // ------------------------------------------------------------------ draft lifecycle + numbering
  describe('draft lifecycle and numbering', () => {
    it('creates, reads, updates and deletes drafts', async () => {
      const created = await A.post(
        '/ledger/journal-entries',
        entry('2026-01-15', [line(a('1101'), '1500.50', '0', 'Бэлнээр'), line(a('5101'), '0', '1500.50')], 'Хувь нийлүүлсэн', 'ГД-1'),
      ).expect(201);
      expect(created.body).toMatchObject({
        status: 'draft',
        number: null,
        reference: 'ГД-1',
        totalDebit: '1500.50',
        totalCredit: '1500.50',
        reversalOfId: null,
        reversedById: null,
        postedAt: null,
      });
      expect(created.body.lines).toEqual([
        expect.objectContaining({ lineNo: 1, accountCode: '1101', accountName: 'Касс (төгрөг)', debit: '1500.50', credit: '0.00', description: 'Бэлнээр' }),
        expect.objectContaining({ lineNo: 2, accountCode: '5101', debit: '0.00', credit: '1500.50', description: null }),
      ]);

      const id = created.body.id as string;
      const updated = await A.put(
        `/ledger/journal-entries/${id}`,
        entry('2026-01-16', [line(a('1103'), '200', '0'), line(a('1101'), '100', '0'), line(a('5101'), '0', '300')], 'Зассан'),
      ).expect(200);
      expect(updated.body).toMatchObject({ date: '2026-01-16', description: 'Зассан', reference: null, totalDebit: '300.00' });
      expect(updated.body.lines.map((l: { accountCode: string }) => l.accountCode)).toEqual(['1103', '1101', '5101']);

      const got = await A.get(`/ledger/journal-entries/${id}`).expect(200);
      expect(got.body).toEqual(updated.body);

      await A.del(`/ledger/journal-entries/${id}`).expect(204);
      await A.get(`/ledger/journal-entries/${id}`).expect(404);
    });

    it('assigns gapless sequential numbers per company and year on post', async () => {
      const e1 = await createAndPost(A, simpleEntry('2026-01-20', '10.00'));
      // Ноорог дугаар авахгүй; амжилтгүй батлалт дугаар идэхгүй
      const pending = await createDraft(A, simpleEntry('2030-01-01', '1.00')); // тайлант үе байхгүй
      await A.post(`/ledger/journal-entries/${pending.id}/post`).expect(400);
      const e2 = await createAndPost(A, simpleEntry('2026-01-05', '20.00'));
      const e3 = await createAndPost(A, simpleEntry('2026-03-01', '30.00'));
      expect([e1.number, e2.number, e3.number]).toEqual(['ЖБ-2026-000001', 'ЖБ-2026-000002', 'ЖБ-2026-000003']);
      expect(e1.status).toBe('posted');
      await A.del(`/ledger/journal-entries/${pending.id}`).expect(204);

      // Б компани өөрийн тоолууртай; 2027 оны бичилт 2027 оны дугаартай
      const b1 = await createAndPost(B, simpleEntry('2027-01-10', '5.00', () => b));
      const b2 = await createAndPost(B, simpleEntry('2026-08-10', '5.00', () => b));
      const b3 = await createAndPost(B, simpleEntry('2027-02-10', '5.00', () => b));
      expect([b1.number, b2.number, b3.number]).toEqual(['ЖБ-2027-000001', 'ЖБ-2026-000001', 'ЖБ-2027-000002']);
    });

    it('stays gapless under concurrent posting', async () => {
      const drafts = await Promise.all([1, 2, 3, 4, 5, 6].map(() => createDraft(A, simpleEntry('2026-04-01', '1.00'))));
      const results = await Promise.all(drafts.map((d) => A.post(`/ledger/journal-entries/${d.id}/post`)));
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
      const numbers = results.map((r) => r.body.number as string).sort();
      expect(numbers).toEqual([4, 5, 6, 7, 8, 9].map((n) => `ЖБ-2026-${String(n).padStart(6, '0')}`));
    });

    it('posted entries are immutable', async () => {
      const e = await createAndPost(A, simpleEntry('2026-01-21', '7.00'));
      await A.put(`/ledger/journal-entries/${e.id}`, simpleEntry('2026-01-21', '8.00')).expect(409);
      await A.del(`/ledger/journal-entries/${e.id}`).expect(409);
      await A.post(`/ledger/journal-entries/${e.id}/post`).expect(409);
      const got = await A.get(`/ledger/journal-entries/${e.id}`).expect(200);
      expect(got.body).toMatchObject({ status: 'posted', totalDebit: '7.00' });
      expect(got.body.postedAt).toEqual(expect.any(String));
    });

    it('lists entries with filters and pagination', async () => {
      const all = await A.get('/ledger/journal-entries?pageSize=200').expect(200);
      expect(all.body.total).toBeGreaterThanOrEqual(10);
      expect(all.body.items[0]).toEqual(
        expect.objectContaining({ id: expect.any(String), status: expect.any(String), totalDebit: expect.any(String), createdAt: expect.any(String) }),
      );
      const dates = (all.body.items as { date: string }[]).map((x) => x.date);
      expect(dates).toEqual([...dates].sort().reverse());

      const page = await A.get('/ledger/journal-entries?page=2&pageSize=3').expect(200);
      expect(page.body).toMatchObject({ page: 2, pageSize: 3, total: all.body.total });
      expect(page.body.items).toHaveLength(3);
      expect(page.body.items[0].id).toBe(all.body.items[3].id);

      const jan = await A.get('/ledger/journal-entries?from=2026-01-01&to=2026-01-31&status=posted').expect(200);
      expect(jan.body.items.length).toBeGreaterThan(0);
      expect(
        (jan.body.items as { date: string; status: string }[]).every((x) => x.status === 'posted' && x.date.startsWith('2026-01')),
      ).toBe(true);
      await A.get('/ledger/journal-entries?status=bogus').expect(400);
    });
  });

  // ------------------------------------------------------------------ periods
  describe('fiscal periods', () => {
    it('rejects posting into a closed period; reopen allows it', async () => {
      const feb = await periodOf(A, 2026, 2);
      const draft = await createDraft(A, simpleEntry('2026-02-10', '50.00'));

      const closed = await A.post(`/ledger/periods/${feb.id}/close`).expect(200);
      expect(closed.body).toMatchObject({ id: feb.id, status: 'closed' });
      await A.post(`/ledger/periods/${feb.id}/close`).expect(409);

      const res = await A.post(`/ledger/journal-entries/${draft.id}/post`).expect(400);
      expect(JSON.stringify(res.body.message)).toContain('хаагдсан');
      expect((await A.get(`/ledger/journal-entries/${draft.id}`).expect(200)).body.status).toBe('draft');

      await A.post(`/ledger/periods/${feb.id}/reopen`).expect(200);
      await A.post(`/ledger/periods/${feb.id}/reopen`).expect(409);
      const posted = await A.post(`/ledger/journal-entries/${draft.id}/post`).expect(200);
      expect(posted.body.status).toBe('posted');
    });

    it('rejects posting a date outside any period', async () => {
      const d = await createDraft(A, simpleEntry('2027-01-05', '1.00'));
      const res = await A.post(`/ledger/journal-entries/${d.id}/post`).expect(400);
      expect(JSON.stringify(res.body.message)).toContain('тайлант үе');
    });

    it('enforces roles: close = owner/chief_accountant, reopen = owner', async () => {
      const may = await periodOf(A, 2026, 5);
      await client(ctx, companyA, 'accountant').post(`/ledger/periods/${may.id}/close`).expect(403);
      await client(ctx, companyA, 'chief_accountant').post(`/ledger/periods/${may.id}/close`).expect(200);
      await client(ctx, companyA, 'chief_accountant').post(`/ledger/periods/${may.id}/reopen`).expect(403);
      await client(ctx, companyA, 'owner').post(`/ledger/periods/${may.id}/reopen`).expect(200);
    });
  });

  // ------------------------------------------------------------------ reversal
  describe('reversal (сторно)', () => {
    let original: { id: string; number: string };

    beforeAll(async () => {
      original = await createAndPost(
        A,
        entry('2026-06-10', [line(a('7303'), '300000.00', '0', 'Түрээс'), line(a('1103'), '0', '300000.00')], 'Оффисын түрээс'),
      );
    });

    it('rejects reversing a draft, a date before the original, or into a closed period', async () => {
      const draft = await createDraft(A, simpleEntry('2026-06-11', '1.00'));
      await A.post(`/ledger/journal-entries/${draft.id}/reverse`, { date: '2026-06-12' }).expect(409);
      await A.post(`/ledger/journal-entries/${original.id}/reverse`, { date: '2026-06-09' }).expect(400);
      const jul = await periodOf(A, 2026, 7);
      await A.post(`/ledger/periods/${jul.id}/close`).expect(200);
      await A.post(`/ledger/journal-entries/${original.id}/reverse`, { date: '2026-07-01' }).expect(400);
      await A.post(`/ledger/periods/${jul.id}/reopen`).expect(200);
      await A.post(`/ledger/journal-entries/${original.id}/reverse`, { date: 'bad' }).expect(400);
      expect((await A.get(`/ledger/journal-entries/${original.id}`).expect(200)).body.status).toBe('posted');
    });

    it('creates a posted mirror entry and links both ways', async () => {
      const before = await A.get('/ledger/journal-entries?pageSize=200').expect(200);
      const lastNumber = (before.body.items as { number: string | null }[])
        .map((x) => x.number)
        .filter((n): n is string => n !== null && n.startsWith('ЖБ-2026-'))
        .sort()
        .pop()!;

      const res = await A.post(`/ledger/journal-entries/${original.id}/reverse`, { date: '2026-07-02' }).expect(200);
      const reversal = res.body;
      expect(reversal).toMatchObject({
        status: 'posted',
        date: '2026-07-02',
        reversalOfId: original.id,
        reversedById: null,
        reference: original.number,
        totalDebit: '300000.00',
        totalCredit: '300000.00',
      });
      expect(reversal.description).toContain(original.number);
      expect(Number(reversal.number.slice(-6))).toBe(Number(lastNumber.slice(-6)) + 1);
      expect(reversal.lines).toEqual([
        expect.objectContaining({ accountCode: '7303', debit: '0.00', credit: '300000.00', description: 'Түрээс' }),
        expect.objectContaining({ accountCode: '1103', debit: '300000.00', credit: '0.00' }),
      ]);

      const orig = await A.get(`/ledger/journal-entries/${original.id}`).expect(200);
      expect(orig.body).toMatchObject({ status: 'reversed', reversedById: reversal.id, number: original.number });

      // Дахин буцаах, засах, устгах боломжгүй
      await A.post(`/ledger/journal-entries/${original.id}/reverse`, { date: '2026-07-03' }).expect(409);
      await A.put(`/ledger/journal-entries/${original.id}`, simpleEntry('2026-06-10', '1.00')).expect(409);
      await A.del(`/ledger/journal-entries/${original.id}`).expect(409);
    });

    it('uses the custom description when given', async () => {
      const e = await createAndPost(A, simpleEntry('2026-06-15', '12.34'));
      const r = await A.post(`/ledger/journal-entries/${e.id}/reverse`, { date: '2026-06-15', description: 'Алдаа засав' }).expect(200);
      expect(r.body.description).toBe('Алдаа засав');
    });
  });

  // ------------------------------------------------------------------ tenant isolation
  describe('tenant isolation (query level)', () => {
    let entryA: { id: string };
    let draftA: { id: string };

    beforeAll(async () => {
      entryA = await createAndPost(A, simpleEntry('2026-08-01', '99.00'));
      draftA = await createDraft(A, simpleEntry('2026-08-02', '1.00'));
    });

    it("company B cannot read, change, post, reverse or delete company A's entries (404)", async () => {
      await B.get(`/ledger/journal-entries/${entryA.id}`).expect(404);
      await B.put(`/ledger/journal-entries/${draftA.id}`, simpleEntry('2026-08-02', '2.00', () => b)).expect(404);
      await B.post(`/ledger/journal-entries/${draftA.id}/post`).expect(404);
      await B.del(`/ledger/journal-entries/${draftA.id}`).expect(404);
      await B.post(`/ledger/journal-entries/${entryA.id}/reverse`, { date: '2026-08-03' }).expect(404);
      expect((await A.get(`/ledger/journal-entries/${draftA.id}`).expect(200)).body.status).toBe('draft');
      expect((await A.get(`/ledger/journal-entries/${entryA.id}`).expect(200)).body.status).toBe('posted');
    });

    it("company B does not see A's entries, accounts or periods", async () => {
      const list = await B.get('/ledger/journal-entries?pageSize=200').expect(200);
      const ids = (list.body.items as { id: string }[]).map((x) => x.id);
      expect(ids).not.toContain(entryA.id);
      expect(ids).not.toContain(draftA.id);

      const accounts = (await B.get('/ledger/accounts').expect(200)).body as AccountDto[];
      expect(accounts.some((x) => x.id === a('1101'))).toBe(false);
      await B.patch(`/ledger/accounts/${a('1101')}`, { name: 'Хакердсан' }).expect(404);
      await B.get(`/ledger/reports/general-ledger?accountId=${a('1101')}&from=2026-01-01&to=2026-12-31`).expect(404);

      const febA = await periodOf(A, 2026, 2);
      await B.post(`/ledger/periods/${febA.id}/close`).expect(404);
      expect((await periodOf(A, 2026, 2)).status).toBe('open');
    });

    it('rejects malformed ids', async () => {
      await A.get('/ledger/journal-entries/not-a-uuid').expect(400);
    });
  });
});
