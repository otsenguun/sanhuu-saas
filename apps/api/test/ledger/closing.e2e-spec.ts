import { StatementsModule } from '../../src/modules/statements/statements.module';
import {
  type AccountDto,
  type Client,
  client,
  createCompany,
  createLedgerTestApp,
  destroyLedgerTestApp,
  type LedgerTestContext,
  line,
} from './ledger-test-app';

jest.setTimeout(120_000);

interface LineDto {
  accountId: string;
  debit: string;
  credit: string;
}
interface Preview {
  fiscalYear: number;
  endDate: string;
  carryForwardDate: string;
  lines: { accountId: string; balance: string }[];
  totalRevenue: string;
  totalExpense: string;
  netProfit: string;
  closingEntryId: string | null;
  carryForwardEntryId: string | null;
  blockers: string[];
}
interface Period {
  id: string;
  year: number;
  month: number;
  status: string;
}

describe('Iteration 11b: period close checklist & year-end close (e2e)', () => {
  let ctx: LedgerTestContext;
  let A: Client;
  let companyA: string;
  let code: (c: string) => string;
  let revenue: string;
  let expense: string;
  let periods2026: Period[];

  const post = async (date: string, lines: object[]) => {
    const d = (await A.post('/ledger/journal-entries', { date, description: 'Гүйлгээ', lines }).expect(201)).body;
    await A.post(`/ledger/journal-entries/${d.id}/post`).expect(200);
  };
  const preview = async (): Promise<Preview> => (await A.get('/ledger/year-end-close?fiscalYear=2026').expect(200)).body;
  const lines = async (id: string): Promise<LineDto[]> => (await A.get(`/ledger/journal-entries/${id}`).expect(200)).body.lines;

  beforeAll(async () => {
    ctx = await createLedgerTestApp({ imports: [StatementsModule] });
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Хаалт ХХК' });
    A = client(ctx, companyA);
    const accounts = (await A.get('/ledger/accounts').expect(200)).body as AccountDto[];
    code = (c) => accounts.find((a) => a.code === c)!.id;
    const postable = (t: string) => accounts.filter((a) => a.type === t && !a.isGroup && a.isActive);
    revenue = (postable('revenue').find((a) => a.code === '6101') ?? postable('revenue')[0]).id;
    expense = postable('expense')[0].id;
    periods2026 = (await A.get('/ledger/periods?year=2026').expect(200)).body;

    await post('2026-03-10', [line(code('1101'), '1000000.00', '0'), line(revenue, '0', '1000000.00')]);
    await post('2026-12-20', [line(expense, '300000.00', '0'), line(code('1101'), '0', '300000.00')]);
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  describe('month-end checklist', () => {
    it('reports drafts and missing month-end tasks as warnings', async () => {
      const dec = periods2026.find((p) => p.month === 12)!;
      await A.post('/ledger/journal-entries', { date: '2026-12-05', description: 'Ноорог', lines: [line(expense, '1.00', '0'), line(code('1101'), '0', '1.00')] }).expect(201);
      const c = (await A.get(`/ledger/periods/${dec.id}/close-checklist`).expect(200)).body;
      expect(c).toMatchObject({ year: 2026, month: 12, status: 'open' });
      const byKey = new Map(c.items.map((i: { key: string }) => [i.key, i]));
      expect(byKey.get('draft_journal')).toMatchObject({ status: 'warning', count: 1, link: '/journal' });
      expect(byKey.get('draft_cash')).toMatchObject({ status: 'ok', count: 0 });
      expect(byKey.get('depreciation')).toMatchObject({ status: 'ok' });
      expect(byKey.get('fx_revaluation')).toMatchObject({ status: 'ok' });
      expect(c.warnings).toBe(1);
      const list = (await A.get('/ledger/journal-entries?status=draft').expect(200)).body;
      for (const e of list.items) await A.del(`/ledger/journal-entries/${e.id}`).expect(204);
    });
  });

  describe('year-end close', () => {
    it('lists blockers: open months and missing next-year period', async () => {
      const p = await preview();
      expect(p).toMatchObject({ endDate: '2026-12-31', carryForwardDate: '2027-01-01', totalRevenue: '1000000.00', totalExpense: '300000.00', netProfit: '700000.00' });
      expect(p.blockers.join('\n')).toContain('Хаагдаагүй үе');
      expect(p.blockers.join('\n')).toContain('2027');
      await A.post('/ledger/year-end-close', { fiscalYear: 2026 }).expect(400);
    });

    it('closes revenue/expense into 5302 and carries it to 5301 on the first day of next year', async () => {
      for (const p of periods2026.filter((x) => x.month < 12)) await A.post(`/ledger/periods/${p.id}/close`).expect(200);
      await A.post('/ledger/periods/years', { year: 2027 }).expect(201);
      expect((await preview()).blockers).toEqual([]);

      await client(ctx, companyA, 'accountant').post('/ledger/year-end-close', { fiscalYear: 2026 }).expect(403);
      const after = (await A.post('/ledger/year-end-close', { fiscalYear: 2026 }).expect(200)).body as Preview;
      expect(after).toMatchObject({ lines: [], blockers: [] });
      expect(after.closingEntryId).toBeTruthy();
      expect(after.carryForwardEntryId).toBeTruthy();

      const closing = await lines(after.closingEntryId!);
      expect(closing).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ accountId: revenue, debit: '1000000.00' }),
          expect.objectContaining({ accountId: expense, credit: '300000.00' }),
          expect.objectContaining({ accountId: code('5302'), credit: '700000.00' }),
        ]),
      );
      const cf = await lines(after.carryForwardEntryId!);
      expect(cf).toEqual([
        expect.objectContaining({ accountId: code('5302'), debit: '700000.00' }),
        expect.objectContaining({ accountId: code('5301'), credit: '700000.00' }),
      ]);
    });

    it('keeps the income statement for the closed year and refuses double close / journal edits', async () => {
      const is = (await A.get('/statements/income?from=2026-01-01&to=2026-12-31').expect(200)).body;
      expect(is.netProfit.current).toBe('700000.00');
      await A.post('/ledger/year-end-close', { fiscalYear: 2026 }).expect(409);
      const p = await preview();
      await A.post(`/ledger/journal-entries/${p.closingEntryId}/reverse`, { date: '2026-12-31' }).expect(409);
    });

    it('can be cancelled (both entries reversed) and redone', async () => {
      await client(ctx, companyA, 'cashier').post('/ledger/year-end-close/cancel', { fiscalYear: 2026 }).expect(403);
      const c = (await A.post('/ledger/year-end-close/cancel', { fiscalYear: 2026 }).expect(200)).body as Preview;
      expect(c).toMatchObject({ closingEntryId: null, carryForwardEntryId: null, netProfit: '700000.00' });
      expect(c.lines).toHaveLength(2);
      await A.post('/ledger/year-end-close/cancel', { fiscalYear: 2026 }).expect(409);
      await A.post('/ledger/year-end-close', { fiscalYear: 2026 }).expect(200);
    });

    it('next fiscal year starts clean once the previous year is closed', async () => {
      await post('2027-02-01', [line(code('1101'), '10.00', '0'), line(revenue, '0', '10.00')]);
      const p27 = (await A.get('/ledger/year-end-close?fiscalYear=2027').expect(200)).body as Preview;
      expect(p27.netProfit).toBe('10.00');
      expect(p27.blockers.join('\n')).not.toContain('Өмнөх тайлант жил');
    });
  });
});
