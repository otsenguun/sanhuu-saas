import { sql } from 'drizzle-orm';
import { JournalService } from '../../src/modules/ledger/journal/journal.service';
import {
  accountIds,
  type Client,
  client,
  createCompany,
  createLedgerTestApp,
  createPartner,
  destroyLedgerTestApp,
  type LedgerTestContext,
  line,
} from './ledger-test-app';

jest.setTimeout(60_000);

interface LineDto {
  accountId: string;
  debit: string;
  credit: string;
  partnerId?: string | null;
  partnerName?: string | null;
}
interface EntryDto {
  id: string;
  number: string | null;
  status: string;
  reference: string | null;
  lines: LineDto[];
}
interface PeriodDto {
  id: string;
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  status: string;
}

describe('Ledger iteration 2: partner lines, entry source, fiscal years, partner balances (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let companyB: string;
  let A: Client;
  let B: Client;
  let a: (code: string) => string;
  let partnerX: string; // "Алтан ХХК"
  let partnerY: string; // "Бор ХХК"
  let partnerInactive: string;
  let partnerOfB: string;

  const entry = (date: string, lines: object[], description = 'Тест') => ({ date, description, lines });
  const postEntry = async (api: Client, body: object): Promise<EntryDto> => {
    const d = await api.post('/ledger/journal-entries', body).expect(201);
    const res = await api.post(`/ledger/journal-entries/${d.body.id}/post`).expect(200);
    return res.body as EntryDto;
  };

  beforeAll(async () => {
    ctx = await createLedgerTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 7, name: 'Б ХХК' });
    A = client(ctx, companyA);
    B = client(ctx, companyB);
    a = await accountIds(A);
    partnerX = await createPartner(ctx, companyA, { name: 'Алтан ХХК', registrationNumber: '1234567' });
    partnerY = await createPartner(ctx, companyA, { name: 'Бор ХХК' });
    partnerInactive = await createPartner(ctx, companyA, { name: 'Хуучин ХХК', isActive: false });
    partnerOfB = await createPartner(ctx, companyB, { name: 'Б-гийн харилцагч' });
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  // ------------------------------------------------------------------ partner on lines
  describe('partnerId on journal lines', () => {
    it('stores partnerId and returns partnerName on lines (null when absent)', async () => {
      const res = await A.post(
        '/ledger/journal-entries',
        entry('2026-02-01', [line(a('1201'), '500.00', '0', undefined, partnerX), line(a('6101'), '0', '500.00')]),
      ).expect(201);
      const e = res.body as EntryDto;
      expect(e.lines[0]).toMatchObject({ partnerId: partnerX, partnerName: 'Алтан ХХК' });
      expect(e.lines[1]).toMatchObject({ partnerId: null, partnerName: null });
      await A.del(`/ledger/journal-entries/${e.id}`).expect(204);
    });

    it('rejects an inactive partner or a partner of another company (400)', async () => {
      await A.post(
        '/ledger/journal-entries',
        entry('2026-02-01', [line(a('1201'), '1.00', '0', undefined, partnerInactive), line(a('6101'), '0', '1.00')]),
      ).expect(400);
      await A.post(
        '/ledger/journal-entries',
        entry('2026-02-01', [line(a('1201'), '1.00', '0', undefined, partnerOfB), line(a('6101'), '0', '1.00')]),
      ).expect(400);
    });

    it('re-validates the partner on post (deactivated after the draft → 400), and reversal keeps partners', async () => {
      const tmp = await createPartner(ctx, companyA, { name: 'Түр ХХК' });
      const d = await A.post(
        '/ledger/journal-entries',
        entry('2026-02-02', [line(a('1201'), '10.00', '0', undefined, tmp), line(a('6101'), '0', '10.00')]),
      ).expect(201);
      await ctx.db.withTenant(companyA, (tx) => tx.execute(sql`update partners.partners set is_active = false where id = ${tmp}`));
      await A.post(`/ledger/journal-entries/${d.body.id}/post`).expect(400);
      await ctx.db.withTenant(companyA, (tx) => tx.execute(sql`update partners.partners set is_active = true where id = ${tmp}`));
      await A.post(`/ledger/journal-entries/${d.body.id}/post`).expect(200);
      const rev = await A.post(`/ledger/journal-entries/${d.body.id}/reverse`, { date: '2026-02-03' }).expect(200);
      expect((rev.body as EntryDto).lines[0]).toMatchObject({ credit: '10.00', partnerId: tmp, partnerName: 'Түр ХХК' });
    });
  });

  // ------------------------------------------------------------------ entry source guard + internal API
  describe('entry source & internal posting API', () => {
    let journal: JournalService;
    let treasuryEntry: EntryDto;

    beforeAll(async () => {
      journal = ctx.app.get(JournalService);
      treasuryEntry = (await ctx.db.withTenant(companyA, (tx) =>
        journal.createPostedEntry(tx, {
          companyId: companyA,
          userId: ctx.userId,
          date: '2026-03-01',
          description: 'Касс орлого (treasury)',
          reference: 'КО-2026-000001',
          source: 'treasury',
          lines: [line(a('1101'), '700.00', '0'), line(a('1201'), '0', '700.00', undefined, partnerX)],
        }),
      )) as unknown as EntryDto;
    });

    it('createPostedEntry posts with the shared numbering', async () => {
      expect(treasuryEntry.status).toBe('posted');
      expect(treasuryEntry.number).toMatch(/^ЖБ-2026-\d{6}$/);
      expect(treasuryEntry.reference).toBe('КО-2026-000001');
      expect(treasuryEntry.lines[1]).toMatchObject({ partnerId: partnerX, partnerName: 'Алтан ХХК' });
    });

    it('manual PUT / DELETE / post / reverse of a treasury entry → 409', async () => {
      const id = treasuryEntry.id;
      const body = entry('2026-03-01', [line(a('1101'), '1.00', '0'), line(a('5101'), '0', '1.00')]);
      const put = await A.put(`/ledger/journal-entries/${id}`, body).expect(409);
      expect(JSON.stringify(put.body.message)).toContain('мөнгөн баримт');
      await A.del(`/ledger/journal-entries/${id}`).expect(409);
      await A.post(`/ledger/journal-entries/${id}/post`).expect(409);
      await A.post(`/ledger/journal-entries/${id}/reverse`, { date: '2026-03-02' }).expect(409);
    });

    it('reverseEntry requires the matching source and reverses inside the caller transaction', async () => {
      await expect(
        ctx.db.withTenant(companyA, (tx) =>
          journal.reverseEntry(tx, { companyId: companyA, userId: ctx.userId, entryId: treasuryEntry.id, date: '2026-03-02', source: 'manual' }),
        ),
      ).rejects.toMatchObject({ status: 409 });

      const rev = await ctx.db.withTenant(companyA, (tx) =>
        journal.reverseEntry(tx, { companyId: companyA, userId: ctx.userId, entryId: treasuryEntry.id, date: '2026-03-02', source: 'treasury' }),
      );
      expect(rev.reversalOfId).toBe(treasuryEntry.id);
      const original = await A.get(`/ledger/journal-entries/${treasuryEntry.id}`).expect(200);
      expect(original.body.status).toBe('reversed');
      // сторно бичилт ч treasury эх үүсвэртэй → журналаас өөрчлөхгүй
      await A.post(`/ledger/journal-entries/${rev.id}/reverse`, { date: '2026-03-03' }).expect(409);
    });

    it('a failing createPostedEntry rolls back everything the caller did in the same transaction', async () => {
      const before = await A.get('/ledger/journal-entries?pageSize=200').expect(200);
      await expect(
        ctx.db.withTenant(companyA, async (tx) => {
          await journal.createPostedEntry(tx, {
            companyId: companyA,
            userId: ctx.userId,
            date: '2026-03-05',
            description: 'Эхний',
            source: 'treasury',
            lines: [line(a('1101'), '5.00', '0'), line(a('5101'), '0', '5.00')],
          });
          // хоёр дахь нь буруу (Дт≠Кт) → бүх transaction буцна
          await journal.createPostedEntry(tx, {
            companyId: companyA,
            userId: ctx.userId,
            date: '2026-03-05',
            description: 'Хоёр дахь',
            source: 'treasury',
            lines: [line(a('1101'), '5.00', '0'), line(a('5101'), '0', '4.00')],
          });
        }),
      ).rejects.toMatchObject({ status: 400 });
      const after = await A.get('/ledger/journal-entries?pageSize=200').expect(200);
      expect(after.body.total).toBe(before.body.total);
    });
  });

  // ------------------------------------------------------------------ fiscal years
  describe('POST /ledger/periods/years', () => {
    it('creates 12 periods from the company fiscal start month (July → Jul 2027 … Jun 2028)', async () => {
      const res = await B.post('/ledger/periods/years', { year: 2027 }).expect(201);
      const periods = res.body as PeriodDto[];
      expect(periods).toHaveLength(12);
      expect(periods[0]).toMatchObject({ year: 2027, month: 7, startDate: '2027-07-01', endDate: '2027-07-31', status: 'open' });
      expect(periods[11]).toMatchObject({ year: 2028, month: 6, startDate: '2028-06-01', endDate: '2028-06-30' });
      const list = await B.get('/ledger/periods?year=2028').expect(200);
      expect((list.body as PeriodDto[]).map((p) => p.month)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('calendar-year company: next year is Jan–Dec; posting into it works', async () => {
      const res = await A.post('/ledger/periods/years', { year: 2027 }).expect(201);
      expect((res.body as PeriodDto[]).map((p) => `${p.year}-${p.month}`)).toEqual(
        Array.from({ length: 12 }, (_, i) => `2027-${i + 1}`),
      );
      await postEntry(A, entry('2027-01-15', [line(a('1101'), '1.00', '0'), line(a('5101'), '0', '1.00')]));
    });

    it('409 when any period of that year already exists (no partial creation)', async () => {
      await A.post('/ledger/periods/years', { year: 2026 }).expect(409);
      await B.post('/ledger/periods/years', { year: 2027 }).expect(409);
      // B: 2026-07..2027-06 нь seed-ээр үүссэн; 2026 жил (2026-07 эхлэл) давхцана
      await B.post('/ledger/periods/years', { year: 2026 }).expect(409);
      const list = await B.get('/ledger/periods').expect(200);
      expect(list.body).toHaveLength(24);
    });

    it('validates input and roles', async () => {
      await A.post('/ledger/periods/years', { year: 1999 }).expect(400);
      await A.post('/ledger/periods/years', {}).expect(400);
      await client(ctx, companyA, 'accountant').post('/ledger/periods/years', { year: 2030 }).expect(403);
      await client(ctx, companyA, 'chief_accountant').post('/ledger/periods/years', { year: 2030 }).expect(201);
    });
  });

  // ------------------------------------------------------------------ partner balances
  describe('GET /ledger/reports/partner-balances', () => {
    let C: Client;
    let c: (code: string) => string;
    let pAltan: string;
    let pBor: string;
    let pZero: string;

    interface Row {
      partnerId: string;
      partnerName: string;
      registrationNumber: string | null;
      accountCode: string;
      openingDebit: string;
      openingCredit: string;
      periodDebit: string;
      periodCredit: string;
      closingDebit: string;
      closingCredit: string;
    }

    beforeAll(async () => {
      const companyC = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'В ХХК' });
      C = client(ctx, companyC);
      c = await accountIds(C);
      pAltan = await createPartner(ctx, companyC, { name: 'Алтан', registrationNumber: '7654321' });
      pBor = await createPartner(ctx, companyC, { name: 'Бор' });
      pZero = await createPartner(ctx, companyC, { name: 'Ажилгүй' });

      // Январь (эхний үлдэгдэлд): Алтан-д 1000 авлага
      await postEntry(C, entry('2026-01-10', [line(c('1201'), '1000.00', '0', undefined, pAltan), line(c('6101'), '0', '1000.00')]));
      // Хоёрдугаар сар: Алтан 400 төлсөн; Бор-оос 300 өглөг; Бор-д 120 авлага
      await postEntry(C, entry('2026-02-05', [line(c('1101'), '400.00', '0'), line(c('1201'), '0', '400.00', undefined, pAltan)]));
      await postEntry(C, entry('2026-02-06', [line(c('7303'), '300.00', '0'), line(c('3101'), '0', '300.00', undefined, pBor)]));
      await postEntry(C, entry('2026-02-07', [line(c('1201'), '120.00', '0', undefined, pBor), line(c('6101'), '0', '120.00')]));
      // Буцаагдсан бичилт тэглэгдэнэ; ноорог тооцогдохгүй
      const rev = await postEntry(C, entry('2026-02-08', [line(c('1201'), '50.00', '0', undefined, pZero), line(c('6101'), '0', '50.00')]));
      await C.post(`/ledger/journal-entries/${rev.id}/reverse`, { date: '2026-02-08' }).expect(200);
      await C.post('/ledger/journal-entries', entry('2026-02-09', [line(c('1201'), '9.00', '0', undefined, pBor), line(c('6101'), '0', '9.00')])).expect(201);
      // Хугацааны гадна (дараа нь)
      await postEntry(C, entry('2026-04-01', [line(c('1201'), '77.00', '0', undefined, pAltan), line(c('6101'), '0', '77.00')]));
    });

    it('rows per account × partner with opening / turnover / closing, sorted by code then name', async () => {
      const res = await C.get('/ledger/reports/partner-balances?from=2026-02-01&to=2026-02-28').expect(200);
      const rows = res.body.rows as Row[];
      expect(rows.map((r) => `${r.accountCode}:${r.partnerName}`)).toEqual(['1201:Ажилгүй', '1201:Алтан', '1201:Бор', '3101:Бор']);
      const altan = rows.find((r) => r.partnerId === pAltan && r.accountCode === '1201')!;
      expect(altan).toMatchObject({
        registrationNumber: '7654321',
        openingDebit: '1000.00',
        openingCredit: '0.00',
        periodDebit: '0.00',
        periodCredit: '400.00',
        closingDebit: '600.00',
        closingCredit: '0.00',
      });
      const zero = rows.find((r) => r.partnerId === pZero)!;
      expect(zero).toMatchObject({ periodDebit: '50.00', periodCredit: '50.00', closingDebit: '0.00', closingCredit: '0.00' });
      expect(rows.find((r) => r.accountCode === '3101')).toMatchObject({ closingCredit: '300.00', closingDebit: '0.00' });
      expect(res.body.totals).toEqual({
        openingDebit: '1000.00',
        openingCredit: '0.00',
        periodDebit: '170.00',
        periodCredit: '750.00',
        closingDebit: '720.00',
        closingCredit: '300.00',
      });
    });

    it('omits zero rows without movement in the range', async () => {
      const res = await C.get('/ledger/reports/partner-balances?from=2026-03-01&to=2026-03-31').expect(200);
      expect((res.body.rows as Row[]).map((r) => `${r.accountCode}:${r.partnerName}`)).toEqual([
        '1201:Алтан',
        '1201:Бор',
        '3101:Бор',
      ]);
    });

    it('filters by account (group includes sub-accounts) and by partner', async () => {
      const byGroup = await C.get(`/ledger/reports/partner-balances?from=2026-01-01&to=2026-12-31&accountId=${c('3100')}`).expect(200);
      expect((byGroup.body.rows as Row[]).map((r) => r.accountCode)).toEqual(['3101']);
      const byPartner = await C.get(`/ledger/reports/partner-balances?from=2026-01-01&to=2026-12-31&partnerId=${pBor}`).expect(200);
      expect((byPartner.body.rows as Row[]).map((r) => r.accountCode)).toEqual(['1201', '3101']);
      expect((byPartner.body.rows as Row[])[0]).toMatchObject({ closingDebit: '120.00' });
    });

    it('validates the query', async () => {
      await C.get('/ledger/reports/partner-balances?from=2026-02-01').expect(400);
      await C.get('/ledger/reports/partner-balances?from=2026-03-01&to=2026-02-01').expect(400);
      await C.get(`/ledger/reports/partner-balances?from=2026-01-01&to=2026-01-31&accountId=${a('1201')}`).expect(404);
    });
  });
});
