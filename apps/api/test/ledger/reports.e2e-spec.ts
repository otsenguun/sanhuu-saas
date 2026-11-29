import {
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

interface TbRow {
  accountId: string;
  code: string;
  name: string;
  isGroup: boolean;
  level: number;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

/**
 * Гараар бодсон сценари (2026 он, сарын тайлант үе):
 *  E1 01-05  Дт 1101 Касс 5,000,000.00          / Кт 5101 Хувьцаат капитал 5,000,000.00
 *  E2 02-10  Дт 1103 Харилцах 2,000,000.00      / Кт 1101 Касс 2,000,000.00
 *  E3 02-15  Дт 1101 Касс 1,100,000.00          / Кт 6101 Орлого 1,000,000.00, Кт 3301 НӨАТ 100,000.00
 *  E4 02-20  Дт 7303 Түрээс 300,000.00          / Кт 1103 Харилцах 300,000.00   → 02-25-нд сторно (E4r)
 *  E5 02-28  Дт 7301 Цалин 800,000.10          / Кт 3201 Цалингийн өглөг 800,000.10
 *  D  02-11  Дт 7303 999 / Кт 1101 999 — НООРОГ (тооцохгүй)
 *  E7 03-05  Дт 3201 800,000.10 / Кт 1103 800,000.10 — хугацааны гадна
 */
describe('Ledger reports: trial balance & general ledger (e2e)', () => {
  let ctx: LedgerTestContext;
  let C: Client;
  let c: (code: string) => string;
  const ids: Record<string, string> = {};

  const post = async (key: string, date: string, lines: object[], description = key) => {
    const d = await C.post('/ledger/journal-entries', { date, description, lines }).expect(201);
    const p = await C.post(`/ledger/journal-entries/${d.body.id}/post`).expect(200);
    ids[key] = p.body.id;
    return p.body as { id: string; number: string };
  };

  beforeAll(async () => {
    ctx = await createLedgerTestApp();
    const companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Тайлан ХХК' });
    C = client(ctx, companyId);
    c = await accountIds(C);

    await post('E1', '2026-01-05', [line(c('1101'), '5000000.00', '0'), line(c('5101'), '0', '5000000.00')], 'Хувь нийлүүлсэн');
    await post('E2', '2026-02-10', [line(c('1103'), '2000000.00', '0'), line(c('1101'), '0', '2000000.00')], 'Банкинд тушаасан');
    await post(
      'E3',
      '2026-02-15',
      [line(c('1101'), '1100000.00', '0'), line(c('6101'), '0', '1000000.00'), line(c('3301'), '0', '100000.00', 'НӨАТ 10%')],
      'Бараа борлуулсан',
    );
    await post('E4', '2026-02-20', [line(c('7303'), '300000.00', '0'), line(c('1103'), '0', '300000.00')], 'Түрээс');
    const r = await C.post(`/ledger/journal-entries/${ids.E4}/reverse`, { date: '2026-02-25' }).expect(200);
    ids.E4r = r.body.id;
    await post('E5', '2026-02-28', [line(c('7301'), '800000.10', '0'), line(c('3201'), '0', '800000.10')], 'Цалин бодсон');
    await C.post('/ledger/journal-entries', {
      date: '2026-02-11',
      description: 'Ноорог',
      lines: [line(c('7303'), '999.00', '0'), line(c('1101'), '0', '999.00')],
    }).expect(201);
    await post('E7', '2026-03-05', [line(c('3201'), '800000.10', '0'), line(c('1103'), '0', '800000.10')], 'Цалин олгосон');
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  describe('trial balance', () => {
    let rows: TbRow[];
    let body: { from: string; to: string; rows: TbRow[]; totals: Record<string, string> };
    const row = (code: string) => rows.find((r) => r.code === code);

    beforeAll(async () => {
      const res = await C.get('/ledger/reports/trial-balance?from=2026-02-01&to=2026-02-28').expect(200);
      body = res.body;
      rows = body.rows;
    });

    it('echoes the range and lists only non-zero accounts and their ancestors, in code order with depth', () => {
      expect(body).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
      expect(rows.map((r) => `${r.code}:${r.level}`)).toEqual([
        '1000:0', '1100:1', '1101:2', '1103:2',
        '3000:0', '3200:1', '3201:2', '3300:1', '3301:2',
        '5000:0', '5100:1', '5101:2',
        '6000:0', '6100:1', '6101:2',
        '7000:0', '7300:1', '7301:2', '7303:2',
      ]);
      expect(row('1100')!.isGroup).toBe(true);
      expect(row('1101')).toMatchObject({ isGroup: false, name: 'Касс (төгрөг)', accountId: c('1101') });
    });

    it('computes leaf opening / turnover / closing (drafts and out-of-range entries excluded)', () => {
      expect(row('1101')).toMatchObject({
        openingDebit: '5000000.00', openingCredit: '0.00',
        periodDebit: '1100000.00', periodCredit: '2000000.00',
        closingDebit: '4100000.00', closingCredit: '0.00',
      });
      expect(row('1103')).toMatchObject({
        openingDebit: '0.00', periodDebit: '2300000.00', periodCredit: '300000.00', closingDebit: '2000000.00',
      });
      expect(row('5101')).toMatchObject({ openingCredit: '5000000.00', periodDebit: '0.00', periodCredit: '0.00', closingCredit: '5000000.00' });
      expect(row('3201')).toMatchObject({ openingCredit: '0.00', periodCredit: '800000.10', closingCredit: '800000.10', closingDebit: '0.00' });
    });

    it('a reversed entry stays in the books and is offset by its reversal', () => {
      // E4 (Дт 300,000) болон сторно (Кт 300,000) хоёулаа гүйлгээнд, үлдэгдэл 0; ноорог 999 ороогүй
      expect(row('7303')).toMatchObject({
        periodDebit: '300000.00', periodCredit: '300000.00', closingDebit: '0.00', closingCredit: '0.00',
      });
    });

    it('rolls balances up to group rows', () => {
      expect(row('1100')).toMatchObject({
        openingDebit: '5000000.00', openingCredit: '0.00',
        periodDebit: '3400000.00', periodCredit: '2300000.00',
        closingDebit: '6100000.00', closingCredit: '0.00',
      });
      expect(row('1000')).toMatchObject({ closingDebit: '6100000.00', periodDebit: '3400000.00' });
      expect(row('3000')).toMatchObject({ periodDebit: '0.00', periodCredit: '900000.10', closingCredit: '900000.10' });
      expect(row('3300')).toMatchObject({ closingCredit: '100000.00' });
      expect(row('7300')).toMatchObject({ periodDebit: '1100000.10', periodCredit: '300000.00', closingDebit: '800000.10' });
    });

    it('totals sum leaf rows only and balance', () => {
      expect(body.totals).toEqual({
        openingDebit: '5000000.00', openingCredit: '5000000.00',
        periodDebit: '4500000.10', periodCredit: '4500000.10',
        closingDebit: '6900000.10', closingCredit: '6900000.10',
      });
    });

    it('balances for any range, including whole year', async () => {
      const res = await C.get('/ledger/reports/trial-balance?from=2026-01-01&to=2026-12-31').expect(200);
      const t = res.body.totals;
      expect(t.openingDebit).toBe('0.00');
      expect(t.periodDebit).toBe(t.periodCredit);
      expect(t.closingDebit).toBe(t.closingCredit);
      expect(res.body.rows.find((r: TbRow) => r.code === '3201')).toMatchObject({ closingDebit: '0.00', closingCredit: '0.00' });
    });

    it('validates the range', async () => {
      await C.get('/ledger/reports/trial-balance?from=2026-03-01&to=2026-02-01').expect(400);
      await C.get('/ledger/reports/trial-balance?from=2026-02-01').expect(400);
      await C.get('/ledger/reports/trial-balance?from=2026-02-30&to=2026-03-01').expect(400);
    });
  });

  describe('general ledger', () => {
    const gl = (accountId: string, from = '2026-02-01', to = '2026-02-28') =>
      C.get(`/ledger/reports/general-ledger?accountId=${accountId}&from=${from}&to=${to}`).expect(200);

    it('debit-normal account: opening + running balance', async () => {
      const res = await gl(c('1101'));
      expect(res.body).toMatchObject({
        account: { id: c('1101'), code: '1101', normalBalance: 'debit' },
        from: '2026-02-01',
        to: '2026-02-28',
        openingBalance: '5000000.00',
        closingBalance: '4100000.00',
      });
      expect(res.body.lines).toEqual([
        expect.objectContaining({ entryId: ids.E2, date: '2026-02-10', description: 'Банкинд тушаасан', debit: '0.00', credit: '2000000.00', balance: '3000000.00' }),
        expect.objectContaining({ entryId: ids.E3, date: '2026-02-15', debit: '1100000.00', credit: '0.00', balance: '4100000.00' }),
      ]);
      expect(res.body.lines[0].entryNumber).toMatch(/^ЖБ-2026-\d{6}$/);
    });

    it('includes the reversed original and its reversal, ordered by date', async () => {
      const res = await gl(c('1103'));
      expect(res.body.openingBalance).toBe('0.00');
      expect(res.body.lines.map((l: { entryId: string; balance: string }) => [l.entryId, l.balance])).toEqual([
        [ids.E2, '2000000.00'],
        [ids.E4, '1700000.00'],
        [ids.E4r, '2000000.00'],
      ]);
      expect(res.body.closingBalance).toBe('2000000.00');
    });

    it('credit-normal account runs in the credit direction; line description overrides entry description', async () => {
      const vat = await gl(c('3301'));
      expect(vat.body.lines).toEqual([expect.objectContaining({ description: 'НӨАТ 10%', credit: '100000.00', balance: '100000.00' })]);

      const payroll = await gl(c('3201'), '2026-02-01', '2026-03-31');
      expect(payroll.body.account.normalBalance).toBe('credit');
      expect(payroll.body.lines.map((l: { balance: string }) => l.balance)).toEqual(['800000.10', '0.00']);
      expect(payroll.body.closingBalance).toBe('0.00');
    });

    it('opening balance accumulates everything before "from"', async () => {
      const res = await gl(c('1101'), '2026-03-01', '2026-03-31');
      expect(res.body).toMatchObject({ openingBalance: '4100000.00', closingBalance: '4100000.00', lines: [] });
    });

    it('group account aggregates its sub-accounts', async () => {
      const res = await gl(c('1100'));
      expect(res.body.openingBalance).toBe('5000000.00');
      expect(res.body.closingBalance).toBe('6100000.00');
      expect(res.body.lines).toHaveLength(5); // E2×2 мөр, E3, E4, E4r
    });

    it('validates input', async () => {
      await C.get(`/ledger/reports/general-ledger?accountId=${c('1101')}&from=2026-02-01`).expect(400);
      await C.get('/ledger/reports/general-ledger?accountId=nope&from=2026-02-01&to=2026-02-28').expect(400);
      await C.get('/ledger/reports/general-ledger?accountId=00000000-0000-4000-8000-000000000000&from=2026-02-01&to=2026-02-28').expect(404);
    });
  });
});
