import {
  accountIds,
  type Client,
  client,
  createCompany,
  createPartner,
  destroyLedgerTestApp,
  type LedgerTestContext,
  line,
} from '../ledger/ledger-test-app';
import { amounts, createStatementsTestApp, ol, postEntry, type StatementRowDto } from './statements-test-app';

jest.setTimeout(60_000);

interface FpDto {
  date: string;
  comparativeDate: string;
  rows: StatementRowDto[];
  totalAssets: { current: string; comparative: string };
  totalLiabilitiesAndEquity: { current: string; comparative: string };
  unclosedProfit: { current: string; comparative: string };
  balanced: boolean;
  difference: { current: string; comparative: string };
  unmapped: { accountId: string; code: string; type: string; lineCode: string | null; current: string; comparative: string }[];
}
interface IsDto {
  from: string;
  to: string;
  comparativeFrom: string;
  comparativeTo: string;
  rows: StatementRowDto[];
  netProfit: { current: string; comparative: string };
  unmapped: FpDto['unmapped'];
}
interface MappingRowDto {
  accountId: string;
  code: string;
  isGroup: boolean;
  ownLineCode: string | null;
  lineCode: string | null;
  lineName: string | null;
  statement: string | null;
  origin: string | null;
}

/**
 * Гараар бодсон сценари (2026, тайлант жил 1-р сараас):
 *  Эхний үлдэгдэл 2026-01-01: Дт Касс 1,000,000; Бараа 600,000; Машин 5,000,000 /
 *     Кт Хур.элэгдэл 1,000,000; Өглөг 500,000; Капитал 4,600,000; Хуримтлагдсан ашиг 500,000
 *  02-10 Борлуулалт: Дт Авлага 1,100,000 / Кт Орлого 1,000,000, НӨАТ 100,000
 *  02-10 Өртөг: Дт 7101 400,000 / Кт Бараа 400,000
 *  02-20 Түрээс: Дт 7303 200,000 / Кт Касс 200,000
 *  02-28 Элэгдэл: Дт 7304 100,000 / Кт 2202 100,000 (контр данс → ҮХ цэвэр дүн буурна)
 *  03-05 Авлага орсон: Дт Харилцах 1,100,000 / Кт Авлага 1,100,000
 *  03-10 Хүү: Дт 8101 50,000 / Кт Харилцах 50,000
 *  03-15 Ханшийн олз Дт 1104 30,000 / Кт 6301; 03-16 гарз Дт 8301 10,000 / Кт 1104
 *  03-20 Цалин 999 → 03-21 сторно (тэглэгдэнэ); 03-30 ноорог 777 (тооцохгүй)
 *  03-25 Буцаалт: Дт 6109 50,000 / Кт Касс 50,000
 *  03-31 ААНОАТ: Дт 9101 25,000 / Кт 3302 25,000
 *  → 1-3 сарын цэвэр ашиг 195,000 (2-р сар 300,000; 3-р сар −105,000); 03-31-нд хөрөнгө 5,920,000.
 */
describe('Financial statements: СБТ, ОДТ, account mapping (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyS: string;
  let S: Client;
  let s: (code: string) => string;

  const fp = async (date: string, api: Client = S) =>
    (await api.get(`/statements/financial-position?date=${date}`).expect(200)).body as FpDto;
  const is = async (from: string, to: string, api: Client = S) =>
    (await api.get(`/statements/income?from=${from}&to=${to}`).expect(200)).body as IsDto;

  beforeAll(async () => {
    ctx = await createStatementsTestApp();
    companyS = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Тайлан ХХК' });
    S = client(ctx, companyS);
    s = await accountIds(S);
    const supplier = await createPartner(ctx, companyS, { name: 'Нийлүүлэгч' });
    const customer = await createPartner(ctx, companyS, { name: 'Худалдан авагч' });

    await S.put('/statements/opening-balances', {
      lines: [
        ol(s('1101'), '1000000.00', '0'),
        ol(s('1504'), '600000.00', '0'),
        ol(s('2102'), '5000000.00', '0'),
        ol(s('2202'), '0', '1000000.00'),
        ol(s('3101'), '0', '500000.00', supplier),
        ol(s('5101'), '0', '4600000.00'),
        ol(s('5301'), '0', '500000.00'),
      ],
    }).expect(200);

    await postEntry(S, '2026-02-10', [
      line(s('1201'), '1100000.00', '0', undefined, customer),
      line(s('6101'), '0', '1000000.00'),
      line(s('3301'), '0', '100000.00'),
    ]);
    await postEntry(S, '2026-02-10', [line(s('7101'), '400000.00', '0'), line(s('1504'), '0', '400000.00')]);
    await postEntry(S, '2026-02-20', [line(s('7303'), '200000.00', '0'), line(s('1101'), '0', '200000.00')]);
    await postEntry(S, '2026-02-28', [line(s('7304'), '100000.00', '0'), line(s('2202'), '0', '100000.00')]);
    await postEntry(S, '2026-03-05', [line(s('1103'), '1100000.00', '0'), line(s('1201'), '0', '1100000.00', undefined, customer)]);
    await postEntry(S, '2026-03-10', [line(s('8101'), '50000.00', '0'), line(s('1103'), '0', '50000.00')]);
    await postEntry(S, '2026-03-15', [line(s('1104'), '30000.00', '0'), line(s('6301'), '0', '30000.00')]);
    await postEntry(S, '2026-03-16', [line(s('8301'), '10000.00', '0'), line(s('1104'), '0', '10000.00')]);
    const wage = await postEntry(S, '2026-03-20', [line(s('7301'), '999.00', '0'), line(s('3201'), '0', '999.00')]);
    await S.post(`/ledger/journal-entries/${wage.id}/reverse`, { date: '2026-03-21' }).expect(200);
    await S.post('/ledger/journal-entries', {
      date: '2026-03-30',
      description: 'Ноорог',
      lines: [line(s('7303'), '777.00', '0'), line(s('1101'), '0', '777.00')],
    }).expect(201);
    await postEntry(S, '2026-03-25', [line(s('6109'), '50000.00', '0'), line(s('1101'), '0', '50000.00')]);
    await postEntry(S, '2026-03-31', [line(s('9101'), '25000.00', '0'), line(s('3302'), '0', '25000.00')]);
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  describe('СБТ (financial position)', () => {
    let r: FpDto;
    beforeAll(async () => {
      r = await fp('2026-03-31');
    });

    it('returns every form line in order with the previous fiscal-year end as comparative', () => {
      expect(r).toMatchObject({ date: '2026-03-31', comparativeDate: '2025-12-31' });
      expect(r.rows[0]).toMatchObject({ code: 'BS_H_ASSETS', kind: 'header', current: null, comparative: null });
      expect(r.rows.at(-1)).toMatchObject({ code: 'BS_TOTAL_LIABILITIES_AND_EQUITY', kind: 'total' });
      expect(r.rows.find((x) => x.code === 'BS_CASH')).toMatchObject({ ref: '1.1.1', name: 'Мөнгө, түүнтэй адилтгах хөрөнгө', level: 2 });
    });

    it('aggregates accounts into lines (drafts excluded, reversed entry offset)', () => {
      expect(amounts(r, 'BS_CASH')).toEqual(['1820000.00', '1000000.00']);
      expect(amounts(r, 'BS_TRADE_RECEIVABLES')).toEqual(['0.00', '0.00']);
      expect(amounts(r, 'BS_INVENTORIES')).toEqual(['200000.00', '600000.00']);
      expect(amounts(r, 'BS_TOTAL_CURRENT_ASSETS')).toEqual(['2020000.00', '1600000.00']);
      expect(amounts(r, 'BS_TRADE_PAYABLES')).toEqual(['500000.00', '500000.00']);
      expect(amounts(r, 'BS_TAX_PAYABLE')).toEqual(['125000.00', '0.00']);
      expect(amounts(r, 'BS_WAGES_PAYABLE')).toEqual(['0.00', '0.00']);
      expect(amounts(r, 'BS_TOTAL_LIABILITIES')).toEqual(['625000.00', '500000.00']);
    });

    it('shows fixed assets net of accumulated depreciation (contra account)', () => {
      expect(amounts(r, 'BS_PPE')).toEqual(['3900000.00', '4000000.00']);
      expect(amounts(r, 'BS_TOTAL_NON_CURRENT_ASSETS')).toEqual(['3900000.00', '4000000.00']);
    });

    it('includes the current-period profit in retained earnings and balances', () => {
      expect(r.unclosedProfit).toEqual({ current: '195000.00', comparative: '0.00' });
      expect(amounts(r, 'BS_RETAINED_EARNINGS')).toEqual(['695000.00', '500000.00']);
      expect(amounts(r, 'BS_TOTAL_EQUITY')).toEqual(['5295000.00', '5100000.00']);
      expect(r.totalAssets).toEqual({ current: '5920000.00', comparative: '5600000.00' });
      expect(r.totalLiabilitiesAndEquity).toEqual(r.totalAssets);
      expect(amounts(r, 'BS_TOTAL_ASSETS')).toEqual(['5920000.00', '5600000.00']);
      expect(r).toMatchObject({ balanced: true, difference: { current: '0.00', comparative: '0.00' }, unmapped: [] });
    });

    it('is balanced at any date (mid-period too)', async () => {
      for (const date of ['2026-01-01', '2026-02-15', '2026-02-28', '2026-12-31']) {
        const x = await fp(date);
        expect([date, x.balanced, x.difference.current]).toEqual([date, true, '0.00']);
      }
    });
  });

  describe('ОДТ (income statement)', () => {
    it('Q1: revenue net of returns, COGS, gross profit, expenses, FX net, tax, net profit; previous quarter comparative', async () => {
      const r = await is('2026-01-01', '2026-03-31');
      expect(r).toMatchObject({ comparativeFrom: '2025-10-01', comparativeTo: '2025-12-31' });
      expect(amounts(r, 'IS_REVENUE')).toEqual(['950000.00', '0.00']);
      expect(amounts(r, 'IS_COST_OF_SALES')).toEqual(['400000.00', '0.00']);
      expect(amounts(r, 'IS_GROSS_PROFIT')).toEqual(['550000.00', '0.00']);
      expect(amounts(r, 'IS_ADMIN_EXPENSES')).toEqual(['300000.00', '0.00']);
      expect(amounts(r, 'IS_FINANCE_COSTS')).toEqual(['50000.00', '0.00']);
      expect(amounts(r, 'IS_FX_GAINS_LOSSES')).toEqual(['20000.00', '0.00']);
      expect(amounts(r, 'IS_PROFIT_BEFORE_TAX')).toEqual(['220000.00', '0.00']);
      expect(amounts(r, 'IS_INCOME_TAX')).toEqual(['25000.00', '0.00']);
      expect(amounts(r, 'IS_NET_PROFIT')).toEqual(['195000.00', '0.00']);
      expect(r.netProfit).toEqual({ current: '195000.00', comparative: '0.00' });
      expect(r.unmapped).toEqual([]);
    });

    it('net profit equals the change of the СБТ retained-earnings line', async () => {
      const cents = (v: string | null) => BigInt(v!.replace('.', ''));
      const q1End = await fp('2026-03-31');
      const q1 = await is('2026-01-01', '2026-03-31');
      const [cur, prev] = amounts(q1End, 'BS_RETAINED_EARNINGS');
      expect(cents(cur) - cents(prev)).toBe(cents(q1.netProfit.current));

      const febEnd = await fp('2026-02-28');
      const march = await is('2026-03-01', '2026-03-31');
      expect(cents(cur) - cents(amounts(febEnd, 'BS_RETAINED_EARNINGS')[0])).toBe(cents(march.netProfit.current));
      expect(cents(amounts(febEnd, 'BS_RETAINED_EARNINGS')[0]) - cents(prev)).toBe(cents(march.netProfit.comparative));
    });

    it('comparative column = previous month for a whole-month range (a loss shows negative)', async () => {
      const r = await is('2026-03-01', '2026-03-31');
      expect(r).toMatchObject({ comparativeFrom: '2026-02-01', comparativeTo: '2026-02-28' });
      expect(amounts(r, 'IS_REVENUE')).toEqual(['-50000.00', '1000000.00']);
      expect(amounts(r, 'IS_GROSS_PROFIT')).toEqual(['-50000.00', '600000.00']);
      expect(amounts(r, 'IS_ADMIN_EXPENSES')).toEqual(['0.00', '300000.00']);
      expect(amounts(r, 'IS_PROFIT_BEFORE_TAX')).toEqual(['-80000.00', '300000.00']);
      expect(r.netProfit).toEqual({ current: '-105000.00', comparative: '300000.00' });
    });

    it('comparative column = same number of days for an arbitrary range', async () => {
      const r = await is('2026-02-15', '2026-03-12');
      expect(r).toMatchObject({ comparativeFrom: '2026-01-20', comparativeTo: '2026-02-14' });
      // 02-20 түрээс 200,000 + 02-28 элэгдэл 100,000; 03-10 хүү 50,000 → −350,000; өмнөх хугацаа: 02-10 ашиг 600,000
      expect(r.netProfit).toEqual({ current: '-350000.00', comparative: '600000.00' });
    });

    it('validates the query', async () => {
      await S.get('/statements/income?from=2026-03-01').expect(400);
      await S.get('/statements/income?from=2026-03-31&to=2026-03-01').expect(400);
      await S.get('/statements/income?from=2026-02-30&to=2026-03-01').expect(400);
      await S.get('/statements/financial-position').expect(400);
      await S.get('/statements/financial-position?date=2026-13-01').expect(400);
    });
  });

  describe('fiscal year not starting in January', () => {
    it('comparative = end of the previous fiscal year (July–June), including the opening balance', async () => {
      const companyJ = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 7, name: 'Долоо ХХК' });
      const J = client(ctx, companyJ);
      const j = await accountIds(J);
      const opening = await J.put('/statements/opening-balances', {
        lines: [ol(j('1103'), '300.00', '0'), ol(j('5101'), '0', '300.00')],
      }).expect(200);
      expect(opening.body.entry.date).toBe('2026-07-01');
      await postEntry(J, '2026-08-01', [line(j('1103'), '50.00', '0'), line(j('6103'), '0', '50.00')]);
      const r = await fp('2026-09-30', J);
      expect(r).toMatchObject({ comparativeDate: '2026-06-30', balanced: true });
      expect(amounts(r, 'BS_CASH')).toEqual(['350.00', '300.00']);
      expect(amounts(r, 'BS_RETAINED_EARNINGS')).toEqual(['50.00', '0.00']);
    });
  });

  describe('unmapped accounts and account mapping', () => {
    let tmpAsset: string;
    let tmpRevenue: string;

    beforeAll(async () => {
      tmpAsset = (await S.post('/ledger/accounts', { code: '1990', name: 'Түр тооцоо', type: 'asset' }).expect(201)).body.id;
      tmpRevenue = (await S.post('/ledger/accounts', { code: '6990', name: 'Түр орлого', type: 'revenue' }).expect(201)).body.id;
      await postEntry(S, '2026-04-10', [line(tmpAsset, '10000.00', '0'), line(s('1101'), '0', '10000.00')]);
      await postEntry(S, '2026-04-12', [line(s('1101'), '5000.00', '0'), line(tmpRevenue, '0', '5000.00')]);
    });

    it('СБТ reports unmapped accounts with balances, leaves them out and flags the imbalance', async () => {
      const r = await fp('2026-04-30');
      expect(r.unmapped).toEqual([
        { accountId: tmpAsset, code: '1990', name: 'Түр тооцоо', type: 'asset', lineCode: null, current: '10000.00', comparative: '0.00' },
        { accountId: tmpRevenue, code: '6990', name: 'Түр орлого', type: 'revenue', lineCode: null, current: '-5000.00', comparative: '0.00' },
      ]);
      expect(r.balanced).toBe(false);
      // хөрөнгө: касс −10,000 + 5,000 (1990 ороогүй); өмч: 6990-ийн ашиг ороогүй
      expect(r.difference).toEqual({ current: '-5000.00', comparative: '0.00' });
      expect(r.totalAssets.current).toBe('5915000.00');
    });

    it('ОДТ reports only unmapped revenue/expense accounts', async () => {
      const r = await is('2026-04-01', '2026-04-30');
      expect(r.unmapped.map((u) => [u.code, u.current])).toEqual([['6990', '-5000.00']]);
      expect(r.netProfit.current).toBe('0.00');
    });

    it('GET account-mapping lists each account with its resolved line and origin', async () => {
      const res = await client(ctx, companyS, 'viewer').get('/statements/account-mapping').expect(200);
      const rows = res.body.accounts as MappingRowDto[];
      const row = (code: string) => rows.find((x) => x.code === code)!;
      expect(res.body.lines.find((l: { code: string }) => l.code === 'BS_CASH')).toMatchObject({
        statement: 'financial_position',
        kind: 'line',
        nature: 'debit',
        section: 'asset',
      });
      expect(row('1100')).toMatchObject({ ownLineCode: 'BS_CASH', lineCode: 'BS_CASH', origin: 'own', statement: 'financial_position' });
      expect(row('1101')).toMatchObject({ ownLineCode: null, lineCode: 'BS_CASH', origin: 'inherited', lineName: 'Мөнгө, түүнтэй адилтгах хөрөнгө' });
      expect(row('1301')).toMatchObject({ lineCode: 'BS_TAX_RECEIVABLES', origin: 'own' });
      expect(row('2202')).toMatchObject({ lineCode: 'BS_PPE' });
      expect(row('7304')).toMatchObject({ lineCode: 'IS_ADMIN_EXPENSES', statement: 'income' });
      expect(row('1990')).toMatchObject({ lineCode: null, origin: null, statement: null });
      // стандарт дансны бүх гүйлгээ бичигдэх данс холбогдсон
      expect(rows.filter((x) => !x.isGroup && !x.lineCode).map((x) => x.code)).toEqual(['1990', '6990']);
    });

    it('PUT account-mapping validates the line and the role', async () => {
      const put = (code: string | null, role = 'owner', id = tmpAsset) =>
        client(ctx, companyS, role).put(`/statements/account-mapping/${id}`, { lineCode: code });
      const wrongSection = await put('IS_REVENUE').expect(400);
      expect(wrongSection.body.message).toContain('мөрд холбох боломжгүй');
      await put('BS_TOTAL_ASSETS').expect(400);
      await put('NO_SUCH_LINE').expect(400);
      await put('bad code').expect(400);
      await put('BS_OTHER_CURRENT_ASSETS', 'viewer').expect(403);
      await put('BS_OTHER_CURRENT_ASSETS', 'accountant').expect(403);
      await put('BS_OTHER_CURRENT_ASSETS', 'owner', '00000000-0000-4000-8000-000000000000').expect(404);
    });

    it('mapping the accounts makes the statements complete and balanced again', async () => {
      const r1 = await client(ctx, companyS, 'chief_accountant')
        .put(`/statements/account-mapping/${tmpAsset}`, { lineCode: 'BS_OTHER_CURRENT_ASSETS' })
        .expect(200);
      expect(r1.body).toMatchObject({ code: '1990', ownLineCode: 'BS_OTHER_CURRENT_ASSETS', lineCode: 'BS_OTHER_CURRENT_ASSETS', origin: 'own' });
      await S.put(`/statements/account-mapping/${tmpRevenue}`, { lineCode: 'IS_OTHER_INCOME' }).expect(200);

      const bs = await fp('2026-04-30');
      expect(bs).toMatchObject({ balanced: true, unmapped: [], difference: { current: '0.00', comparative: '0.00' } });
      expect(amounts(bs, 'BS_OTHER_CURRENT_ASSETS')).toEqual(['10000.00', '0.00']);
      expect(bs.totalAssets.current).toBe('5925000.00');
      const april = await is('2026-04-01', '2026-04-30');
      expect(amounts(april, 'IS_OTHER_INCOME')).toEqual(['5000.00', '0.00']);
      expect(april.netProfit.current).toBe('5000.00');
    });

    it('a group mapping is inherited by sub-accounts; null clears the own setting', async () => {
      const group = (await S.post('/ledger/accounts', { code: '1980', name: 'Түр бүлэг', type: 'asset', isGroup: true }).expect(201)).body.id;
      const child = (await S.post('/ledger/accounts', { code: '1981', name: 'Түр дэд', type: 'asset', parentId: group }).expect(201)).body.id;
      await S.put(`/statements/account-mapping/${group}`, { lineCode: 'BS_OTHER_RECEIVABLES' }).expect(200);
      const rows = (await S.get('/statements/account-mapping').expect(200)).body.accounts as MappingRowDto[];
      expect(rows.find((x) => x.accountId === child)).toMatchObject({ lineCode: 'BS_OTHER_RECEIVABLES', origin: 'inherited' });
      const cleared = await S.put(`/statements/account-mapping/${group}`, { lineCode: null }).expect(200);
      expect(cleared.body).toMatchObject({ ownLineCode: null, lineCode: null, origin: null });
    });
  });

  describe('access and isolation', () => {
    it('viewer can read the statements', async () => {
      const V = client(ctx, companyS, 'viewer');
      await V.get('/statements/financial-position?date=2026-03-31').expect(200);
      await V.get('/statements/income?from=2026-01-01&to=2026-03-31').expect(200);
    });

    it("another company's statements do not include this company's data and its accounts are not reachable", async () => {
      const companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Б ХХК' });
      const B = client(ctx, companyB);
      const bs = await fp('2026-03-31', B);
      expect(bs).toMatchObject({ balanced: true, unmapped: [], totalAssets: { current: '0.00', comparative: '0.00' } });
      expect(bs.rows.filter((x) => x.current !== null && x.current !== '0.00')).toEqual([]);
      const inc = await is('2026-01-01', '2026-03-31', B);
      expect(inc.netProfit).toEqual({ current: '0.00', comparative: '0.00' });
      await B.put(`/statements/account-mapping/${s('1101')}`, { lineCode: 'BS_CASH' }).expect(404);
      const mapping = (await B.get('/statements/account-mapping').expect(200)).body.accounts as MappingRowDto[];
      expect(mapping.some((x) => x.accountId === s('1101'))).toBe(false);
    });
  });
});
