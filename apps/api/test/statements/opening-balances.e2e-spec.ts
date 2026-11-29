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
import { amounts, createStatementsTestApp, ol, openingEntryCounts, postEntry } from './statements-test-app';

jest.setTimeout(60_000);

interface OpeningDto {
  entry: { id: string; number: string; date: string; postedAt: string | null } | null;
  defaultDate: string | null;
  editable: boolean;
  lines: { accountId: string; accountCode: string; partnerId: string | null; partnerName: string | null; debit: string; credit: string }[];
  totalDebit: string;
  totalCredit: string;
}
interface TbRow {
  code: string;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}
interface PeriodDto {
  id: string;
  year: number;
  month: number;
}

describe('Opening balances (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let A: Client;
  let a: (code: string) => string;
  let supplier: string;
  let firstEntry: OpeningDto['entry'];

  /** Дт 6,600,000 = Кт 6,600,000 */
  const openingLines = (cash = '1000000.00', capital = '4600000.00') => [
    ol(a('1101'), cash, '0'),
    ol(a('1504'), '600000.00', '0'),
    ol(a('2102'), '5000000.00', '0'),
    ol(a('2202'), '0', '1000000.00'),
    ol(a('3101'), '0', '500000.00', supplier),
    ol(a('5101'), '0', capital),
    ol(a('5301'), '0', '500000.00'),
  ];
  const tb = async (api: Client, from: string, to: string) => {
    const res = await api.get(`/ledger/reports/trial-balance?from=${from}&to=${to}`).expect(200);
    const rows = res.body.rows as TbRow[];
    return { body: res.body, row: (code: string) => rows.find((r) => r.code === code) };
  };

  beforeAll(async () => {
    ctx = await createStatementsTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Эхлэл ХХК' });
    A = client(ctx, companyA);
    a = await accountIds(A);
    supplier = await createPartner(ctx, companyA, { name: 'Нийлүүлэгч ХХК' });
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  it('GET before any opening: empty, defaults to the first day of the first open period', async () => {
    const res = await A.get('/statements/opening-balances').expect(200);
    expect(res.body).toEqual({
      entry: null,
      defaultDate: '2026-01-01',
      editable: true,
      lines: [],
      totalDebit: '0.00',
      totalCredit: '0.00',
    });
  });

  it('rejects an unbalanced opening with the difference in Mongolian (400) and creates nothing', async () => {
    const res = await A.put('/statements/opening-balances', {
      lines: [ol(a('1101'), '1000.00', '0'), ol(a('5101'), '0', '900.00')],
    }).expect(400);
    expect(res.body.message).toBe('Эхний үлдэгдэл тэнцэхгүй байна: дебит 1,000.00, кредит 900.00, зөрүү 100.00 (дебит илүү)');
    expect((await A.get('/statements/opening-balances').expect(200)).body.entry).toBeNull();
    expect(await openingEntryCounts(ctx, companyA)).toEqual({ active: 0, total: 0 });
  });

  it('rejects invalid lines: both sides, negative, group account, unknown period', async () => {
    await A.put('/statements/opening-balances', { lines: [ol(a('1101'), '5.00', '5.00'), ol(a('5101'), '0', '0')] }).expect(400);
    await A.put('/statements/opening-balances', { lines: [ol(a('1101'), '-5.00', '0'), ol(a('5101'), '0', '-5.00')] }).expect(400);
    const group = await A.put('/statements/opening-balances', { lines: [ol(a('1100'), '5.00', '0'), ol(a('5101'), '0', '5.00')] }).expect(400);
    expect(JSON.stringify(group.body.message)).toContain('бүлэг данс');
    const noPeriod = await A.put('/statements/opening-balances', {
      date: '2030-01-01',
      lines: [ol(a('1101'), '5.00', '0'), ol(a('5101'), '0', '5.00')],
    }).expect(400);
    expect(noPeriod.body.message).toContain('тайлант үе бүртгэгдээгүй');
    await A.put('/statements/opening-balances', { date: '2026-02-30', lines: [] }).expect(400);
    expect(await openingEntryCounts(ctx, companyA)).toEqual({ active: 0, total: 0 });
  });

  it('viewer and accountant can read but not set opening balances (403)', async () => {
    await client(ctx, companyA, 'viewer').get('/statements/opening-balances').expect(200);
    await client(ctx, companyA, 'viewer').put('/statements/opening-balances', { lines: openingLines() }).expect(403);
    await client(ctx, companyA, 'accountant').put('/statements/opening-balances', { lines: openingLines() }).expect(403);
    await client(ctx, companyA, 'cashier').put('/statements/opening-balances', { lines: openingLines() }).expect(403);
  });

  it('chief accountant sets the opening: one posted entry (source=opening), zero lines dropped, partner kept', async () => {
    const res = await client(ctx, companyA, 'chief_accountant')
      .put('/statements/opening-balances', { lines: [...openingLines(), ol(a('1103'), '0', '0')] })
      .expect(200);
    const body = res.body as OpeningDto;
    expect(body.entry).toMatchObject({ date: '2026-01-01' });
    expect(body.entry!.number).toMatch(/^ЖБ-2026-\d{6}$/);
    expect(body).toMatchObject({ editable: true, totalDebit: '6600000.00', totalCredit: '6600000.00' });
    expect(body.lines.map((l) => l.accountCode)).toEqual(['1101', '1504', '2102', '2202', '3101', '5101', '5301']);
    expect(body.lines[4]).toMatchObject({ partnerId: supplier, partnerName: 'Нийлүүлэгч ХХК', credit: '500000.00' });
    firstEntry = body.entry;

    const entry = await A.get(`/ledger/journal-entries/${body.entry!.id}`).expect(200);
    expect(entry.body).toMatchObject({ source: 'opening', status: 'posted', description: 'Эхний үлдэгдэл' });
    expect(await openingEntryCounts(ctx, companyA)).toEqual({ active: 1, total: 1 });
    expect((await A.get('/statements/opening-balances').expect(200)).body).toEqual(body);
  });

  it('manual journal endpoints refuse to change the opening entry (409)', async () => {
    const id = firstEntry!.id;
    const put = await A.put(`/ledger/journal-entries/${id}`, {
      date: '2026-01-01',
      description: 'x',
      lines: [line(a('1101'), '1.00', '0'), line(a('5101'), '0', '1.00')],
    }).expect(409);
    expect(JSON.stringify(put.body.message)).toContain('эхний үлдэгдлээс');
    await A.del(`/ledger/journal-entries/${id}`).expect(409);
    await A.post(`/ledger/journal-entries/${id}/post`).expect(409);
    await A.post(`/ledger/journal-entries/${id}/reverse`, { date: '2026-01-02' }).expect(409);
  });

  it('trial balance from the opening date shows it in the opening columns, not as turnover', async () => {
    const { body, row } = await tb(A, '2026-01-01', '2026-01-31');
    expect(row('1101')).toMatchObject({ openingDebit: '1000000.00', periodDebit: '0.00', periodCredit: '0.00', closingDebit: '1000000.00' });
    expect(row('2202')).toMatchObject({ openingCredit: '1000000.00', closingCredit: '1000000.00' });
    expect(row('2200')).toMatchObject({ openingCredit: '1000000.00' });
    expect(body.totals).toMatchObject({
      openingDebit: '6600000.00',
      openingCredit: '6600000.00',
      periodDebit: '0.00',
      periodCredit: '0.00',
      closingDebit: '6600000.00',
      closingCredit: '6600000.00',
    });
    // Өмнөх хугацааны тайланд орохгүй; дараагийн хугацаанд эхний үлдэгдэлд хэвээр
    expect((await tb(A, '2025-12-01', '2025-12-31')).body.rows).toEqual([]);
    expect((await tb(A, '2026-02-01', '2026-02-28')).row('1101')).toMatchObject({ openingDebit: '1000000.00' });

    const gl = await A.get(`/ledger/reports/general-ledger?accountId=${a('1101')}&from=2026-01-01&to=2026-01-31`).expect(200);
    expect(gl.body).toMatchObject({ openingBalance: '1000000.00', closingBalance: '1000000.00', lines: [] });

    const pb = await A.get('/ledger/reports/partner-balances?from=2026-01-01&to=2026-01-31').expect(200);
    expect(pb.body.rows).toEqual([
      expect.objectContaining({ partnerId: supplier, accountCode: '3101', openingCredit: '500000.00', periodCredit: '0.00' }),
    ]);
  });

  it('СБТ reflects the opening both at the date and in the previous-year-end comparative column', async () => {
    const res = await A.get('/statements/financial-position?date=2026-01-31').expect(200);
    expect(res.body).toMatchObject({ date: '2026-01-31', comparativeDate: '2025-12-31', balanced: true, unmapped: [] });
    expect(amounts(res.body, 'BS_CASH')).toEqual(['1000000.00', '1000000.00']);
    expect(amounts(res.body, 'BS_INVENTORIES')).toEqual(['600000.00', '600000.00']);
    expect(amounts(res.body, 'BS_PPE')).toEqual(['4000000.00', '4000000.00']);
    expect(amounts(res.body, 'BS_RETAINED_EARNINGS')).toEqual(['500000.00', '500000.00']);
    expect(res.body.totalAssets).toEqual({ current: '5600000.00', comparative: '5600000.00' });
    // 2025-12-31-ний СБТ = эхний үлдэгдэл
    const ye = await A.get('/statements/financial-position?date=2025-12-31').expect(200);
    expect(amounts(ye.body, 'BS_TOTAL_ASSETS')).toEqual(['5600000.00', '0.00']);
  });

  it('replacing keeps exactly one active opening entry (old one reversed) and reports show only the new values', async () => {
    const res = await A.put('/statements/opening-balances', { lines: openingLines('1200000.00', '4800000.00') }).expect(200);
    const body = res.body as OpeningDto;
    expect(body.entry!.id).not.toBe(firstEntry!.id);
    expect(body.entry!.date).toBe('2026-01-01');
    expect(body.totalDebit).toBe('6800000.00');
    expect(await openingEntryCounts(ctx, companyA)).toEqual({ active: 1, total: 3 }); // хуучин (reversed) + сторно + шинэ

    const old = await A.get(`/ledger/journal-entries/${firstEntry!.id}`).expect(200);
    expect(old.body.status).toBe('reversed');
    const reversal = await A.get(`/ledger/journal-entries/${old.body.reversedById}`).expect(200);
    expect(reversal.body).toMatchObject({ source: 'opening', date: '2026-01-01', reversalOfId: firstEntry!.id });

    const { body: tbBody, row } = await tb(A, '2026-01-01', '2026-01-31');
    expect(row('1101')).toMatchObject({ openingDebit: '1200000.00', periodDebit: '0.00', periodCredit: '0.00' });
    expect(row('5101')).toMatchObject({ openingCredit: '4800000.00' });
    expect(tbBody.totals).toMatchObject({ openingDebit: '6800000.00', openingCredit: '6800000.00', periodDebit: '0.00' });
    const bs = await A.get('/statements/financial-position?date=2026-01-31').expect(200);
    expect(amounts(bs.body, 'BS_CASH')).toEqual(['1200000.00', '1200000.00']);
    expect(bs.body.balanced).toBe(true);
  });

  it('the opening date must precede every other booked entry (409); the existing date is kept by default', async () => {
    await postEntry(A, '2026-01-15', [line(a('7303'), '1000.00', '0'), line(a('1101'), '0', '1000.00')], 'Түрээс');
    const res = await A.put('/statements/opening-balances', { date: '2026-02-01', lines: openingLines() }).expect(409);
    expect(res.body.message).toContain('өмнө 1 батлагдсан бичилт');
    const ok = await A.put('/statements/opening-balances', { lines: openingLines() }).expect(200);
    expect(ok.body.entry.date).toBe('2026-01-01');
    expect(await openingEntryCounts(ctx, companyA)).toEqual({ active: 1, total: 5 });
  });

  it('an empty list cancels the opening (reversal) and leaves no active opening entry', async () => {
    const res = await A.put('/statements/opening-balances', { lines: [ol(a('1101'), '0', '0')] }).expect(200);
    expect(res.body).toMatchObject({ entry: null, lines: [], defaultDate: '2026-01-01', editable: true });
    expect(await openingEntryCounts(ctx, companyA)).toEqual({ active: 0, total: 6 });
    const { row } = await tb(A, '2026-01-01', '2026-01-31');
    expect(row('1101')).toMatchObject({ openingDebit: '0.00', closingCredit: '1000.00' });
    // дахин оруулж болно
    await A.put('/statements/opening-balances', { lines: openingLines() }).expect(200);
    expect(await openingEntryCounts(ctx, companyA)).toEqual({ active: 1, total: 7 });
  });

  describe('closed periods', () => {
    let C: Client;
    let c: (code: string) => string;
    let periods: PeriodDto[];
    const lines = (amount: string) => [ol(c('1101'), amount, '0'), ol(c('5101'), '0', amount)];
    const period = (month: number) => periods.find((p) => p.year === 2026 && p.month === month)!.id;

    beforeAll(async () => {
      const companyC = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Хаалт ХХК' });
      C = client(ctx, companyC);
      c = await accountIds(C);
      periods = (await C.get('/ledger/periods?year=2026').expect(200)).body as PeriodDto[];
      await C.put('/statements/opening-balances', { lines: lines('100.00') }).expect(200);
    });

    it('closing the period of the opening date blocks replacing it (409) until reopened', async () => {
      await C.post(`/ledger/periods/${period(1)}/close`).expect(200);
      const res = await C.put('/statements/opening-balances', { lines: lines('200.00') }).expect(409);
      expect(res.body.message).toContain('хаагдсан тул эхний үлдэгдлийг солих боломжгүй');
      // огноог өөрчилсөн ч хуучин бичилтийн үе хаалттай тул болохгүй; цуцлах ч болохгүй
      await C.put('/statements/opening-balances', { date: '2026-02-01', lines: lines('200.00') }).expect(409);
      await C.put('/statements/opening-balances', { lines: [] }).expect(409);
      const get = await C.get('/statements/opening-balances').expect(200);
      expect(get.body).toMatchObject({ editable: false, totalDebit: '100.00', defaultDate: '2026-02-01' });

      await C.post(`/ledger/periods/${period(1)}/reopen`).expect(200);
      const moved = await C.put('/statements/opening-balances', { date: '2026-02-01', lines: lines('200.00') }).expect(200);
      expect(moved.body).toMatchObject({ entry: { date: '2026-02-01' }, totalDebit: '200.00', editable: true });
    });

    it('a new date inside a closed period is rejected (409)', async () => {
      await C.post(`/ledger/periods/${period(3)}/close`).expect(200);
      const res = await C.put('/statements/opening-balances', { date: '2026-03-01', lines: lines('300.00') }).expect(409);
      expect(res.body.message).toContain('2026 оны 3-р сарын тайлант үе хаагдсан');
      expect((await C.get('/statements/opening-balances').expect(200)).body.entry.date).toBe('2026-02-01');
    });
  });

  describe('cross-company isolation', () => {
    let B: Client;
    let companyB: string;

    beforeAll(async () => {
      companyB = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Б ХХК' });
      B = client(ctx, companyB);
    });

    it("another company sees no opening, cannot use A's accounts and cannot open A's opening entry", async () => {
      expect((await B.get('/statements/opening-balances').expect(200)).body.entry).toBeNull();
      await B.put('/statements/opening-balances', { lines: openingLines() }).expect(400);
      expect(await openingEntryCounts(ctx, companyB)).toEqual({ active: 0, total: 0 });
      const aOpening = (await A.get('/statements/opening-balances').expect(200)).body as OpeningDto;
      await B.get(`/ledger/journal-entries/${aOpening.entry!.id}`).expect(404);
      const bs = await B.get('/statements/financial-position?date=2026-01-31').expect(200);
      expect(bs.body.totalAssets).toEqual({ current: '0.00', comparative: '0.00' });
    });
  });
});
