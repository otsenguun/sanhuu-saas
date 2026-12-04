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
  line,
} from './ledger-test-app';

jest.setTimeout(90_000);

interface LineDto {
  accountId: string;
  debit: string;
  credit: string;
  partnerId?: string | null;
  currency?: string | null;
  amountCurrency?: string | null;
}
interface EntryDto {
  id: string;
  number: string | null;
  status: string;
  source: string;
  lines: LineDto[];
}

const usd = (l: ReturnType<typeof line>, amountCurrency: string) => ({ ...l, currency: 'USD', amountCurrency });

describe('Iteration 11: currencies, exchange rates, FX revaluation (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let A: Client;
  let a: (code: string) => string;
  let usdBank: string;
  let usdReceivable: string;
  let partnerX: string;
  let janId: string;

  const postEntry = async (date: string, lines: object[]): Promise<EntryDto> => {
    const draft = (await A.post('/ledger/journal-entries', { date, description: 'Валютын гүйлгээ', lines }).expect(201)).body as EntryDto;
    return (await A.post(`/ledger/journal-entries/${draft.id}/post`).expect(200)).body as EntryDto;
  };

  beforeAll(async () => {
    ctx = await createLedgerTestApp({ imports: [TreasuryModule] });
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Валют ХХК' });
    A = client(ctx, companyA);
    a = await accountIds(A);
    partnerX = await createPartner(ctx, companyA, { name: 'Гадаад түнш' });
    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    janId = periods.find((p) => p.month === 1)!.id;
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  describe('accounts', () => {
    it('sets currency only on non-group asset/liability accounts', async () => {
      usdBank = (await A.patch(`/ledger/accounts/${a('1104')}`, { currency: 'USD' }).expect(200)).body.id;
      expect((await A.get('/ledger/accounts').expect(200)).body.find((x: { id: string }) => x.id === usdBank).currency).toBe('USD');
      await A.patch(`/ledger/accounts/${a('6101')}`, { currency: 'USD' }).expect(400);
      const rec = await A.post('/ledger/accounts', {
        code: '120901',
        name: 'Авлага (USD)',
        type: 'asset',
        partnerLedger: 'receivable',
        currency: 'USD',
      }).expect(201);
      usdReceivable = rec.body.id;
      expect(rec.body.currency).toBe('USD');
      await A.post('/ledger/accounts', { code: '120902', name: 'Бүлэг', type: 'asset', isGroup: true, currency: 'USD' }).expect(400);
    });
  });

  describe('exchange rates', () => {
    it('upserts by day and resolves the effective (latest ≤ date) rate', async () => {
      await A.put('/ledger/exchange-rates', { date: '2026-01-15', rates: [{ currency: 'USD', rate: '3399' }] }).expect(200);
      const up = await A.put('/ledger/exchange-rates', {
        date: '2026-01-15',
        rates: [
          { currency: 'USD', rate: '3400' },
          { currency: 'EUR', rate: '3700.5' },
        ],
      }).expect(200);
      expect(up.body.map((r: { currency: string; rate: string }) => [r.currency, Number(r.rate)])).toEqual([
        ['EUR', 3700.5],
        ['USD', 3400],
      ]);
      await A.put('/ledger/exchange-rates', { date: '2026-01-31', rates: [{ currency: 'USD', rate: '3500' }] }).expect(200);

      const eff = await A.get('/ledger/exchange-rates/effective?currency=USD&date=2026-01-20').expect(200);
      expect(eff.body).toMatchObject({ currency: 'USD', rateDate: '2026-01-15' });
      expect(Number(eff.body.rate)).toBe(3400);
      await A.get('/ledger/exchange-rates/effective?currency=USD&date=2026-01-01').expect(404);
      const list = await A.get('/ledger/exchange-rates?currency=USD').expect(200);
      expect(list.body.map((r: { date: string }) => r.date)).toEqual(['2026-01-31', '2026-01-15']);
    });

    it('validates input and roles', async () => {
      await A.put('/ledger/exchange-rates', { date: '2026-01-16', rates: [{ currency: 'MNT', rate: '1' }] }).expect(400);
      await A.put('/ledger/exchange-rates', { date: '2026-01-16', rates: [{ currency: 'USD', rate: '0' }] }).expect(400);
      await client(ctx, companyA, 'viewer')
        .put('/ledger/exchange-rates', { date: '2026-01-16', rates: [{ currency: 'USD', rate: '3401' }] })
        .expect(403);
    });
  });

  describe('journal lines on currency accounts', () => {
    it('requires matching currency and positive amount on currency-account lines only', async () => {
      const draft = (body: object[]) => A.post('/ledger/journal-entries', { date: '2026-01-15', description: 'x', lines: body });
      await draft([line(usdBank, '3400000.00', '0'), line(a('6101'), '0', '3400000.00')]).expect(400);
      await draft([{ ...line(usdBank, '3400000.00', '0'), currency: 'EUR', amountCurrency: '1000.00' }, line(a('6101'), '0', '3400000.00')]).expect(400);
      await draft([usd(line(usdBank, '3400000.00', '0'), '0.00'), line(a('6101'), '0', '3400000.00')]).expect(400);
      await draft([usd(line(usdBank, '3400000.00', '0'), '1000.00'), usd(line(a('6101'), '0', '3400000.00'), '1000.00')]).expect(400);
      await draft([{ ...line(usdBank, '3400000.00', '0'), currency: 'USD' }, line(a('6101'), '0', '3400000.00')]).expect(400);

      const e = await postEntry('2026-01-15', [usd(line(usdBank, '3400000.00', '0'), '1000.00'), line(a('6101'), '0', '3400000.00')]);
      expect(e.lines[0]).toMatchObject({ currency: 'USD', amountCurrency: '1000.00' });
      expect(e.lines[1]).toMatchObject({ currency: null, amountCurrency: null });

      await postEntry('2026-01-20', [
        usd(line(usdReceivable, '680000.00', '0', undefined, partnerX), '200.00'),
        line(a('6101'), '0', '680000.00'),
      ]);
    });

    it('refuses to change the currency of an account that has lines', async () => {
      await A.patch(`/ledger/accounts/${usdBank}`, { currency: 'EUR' }).expect(409);
    });
  });

  describe('treasury documents in currency', () => {
    let cbaId: string;
    let mntCbaId: string;

    beforeAll(async () => {
      cbaId = (await A.post('/treasury/accounts', { kind: 'bank', name: 'Голомт USD', accountId: usdBank }).expect(201)).body.id;
      const accs = (await A.get('/treasury/accounts').expect(200)).body as { id: string; currency?: string | null }[];
      expect(accs.find((x) => x.id === cbaId)!.currency).toBe('USD');
      mntCbaId = accs.find((x) => !x.currency)!.id;
    });

    it('computes MNT = currency × rate and posts the cash line in currency', async () => {
      const base = { type: 'receipt', cashBankAccountId: cbaId, date: '2026-01-25', counterAccountId: a('6101'), description: 'USD орлого' };
      await A.post('/treasury/documents', { ...base, amount: '1.00' }).expect(400);
      await A.post('/treasury/documents', { ...base, amount: '1.00', amountCurrency: '500.00' }).expect(400);
      const doc = (await A.post('/treasury/documents', { ...base, amount: '1.00', amountCurrency: '500.00', rate: '3410' }).expect(201)).body;
      expect(doc).toMatchObject({ amount: '1705000.00', currency: 'USD', amountCurrency: '500.00' });
      const posted = (await A.post(`/treasury/documents/${doc.id}/post`).expect(200)).body;
      const entry = (await A.get(`/ledger/journal-entries/${posted.journalEntryId}`).expect(200)).body as EntryDto;
      expect(entry.lines.find((l) => l.accountId === usdBank)).toMatchObject({ debit: '1705000.00', currency: 'USD', amountCurrency: '500.00' });

      await A.post('/treasury/documents', {
        type: 'receipt',
        cashBankAccountId: mntCbaId,
        date: '2026-01-25',
        counterAccountId: a('6101'),
        description: 'MNT',
        amount: '100.00',
        amountCurrency: '1.00',
        rate: '3400',
      }).expect(400);
    });

    it('refuses transfers involving currency accounts', async () => {
      await A.post('/treasury/transfers', {
        fromCashBankAccountId: cbaId,
        toCashBankAccountId: mntCbaId,
        date: '2026-01-26',
        amount: '1000.00',
        description: 'Валют солих',
      }).expect(400);
    });
  });

  describe('FX revaluation', () => {
    it('previews per account/partner at the period-end rate', async () => {
      const p = (await A.get(`/ledger/fx-revaluation?periodId=${janId}`).expect(200)).body;
      expect(p.date).toBe('2026-01-31');
      expect(p.missingRates).toEqual([]);
      const byAcc = new Map(p.lines.map((l: { accountId: string }) => [l.accountId, l]));
      // 1500 USD: 3 400 000 + 1 705 000 = 5 105 000 → 1500 × 3500 = 5 250 000
      expect(byAcc.get(usdBank)).toMatchObject({ balanceCurrency: '1500.00', balanceMnt: '5105000.00', revaluedMnt: '5250000.00', difference: '145000.00' });
      expect(byAcc.get(usdReceivable)).toMatchObject({ partnerId: partnerX, partnerName: 'Гадаад түнш', difference: '20000.00' });
      expect(p).toMatchObject({ totalGain: '165000.00', totalLoss: '0.00', postedEntryId: null });
      expect(p.gainAccountId).toBe(a('6301'));
    });

    it('posts once per period, cannot be edited from the journal, and can be cancelled', async () => {
      await client(ctx, companyA, 'cashier').post('/ledger/fx-revaluation', { periodId: janId }).expect(403);
      const entry = (await A.post('/ledger/fx-revaluation', { periodId: janId }).expect(201)).body as EntryDto;
      expect(entry).toMatchObject({ source: 'fx_revaluation', status: 'posted' });
      expect(entry.lines.find((l) => l.accountId === a('6301'))!.credit).toBe('165000.00');
      expect(entry.lines.find((l) => l.accountId === usdBank)).toMatchObject({ debit: '145000.00', currency: 'USD', amountCurrency: '0.00' });

      await A.post('/ledger/fx-revaluation', { periodId: janId }).expect(409);
      const after = (await A.get(`/ledger/fx-revaluation?periodId=${janId}`).expect(200)).body;
      expect(after).toMatchObject({ lines: [], postedEntryId: entry.id });
      await A.post(`/ledger/journal-entries/${entry.id}/reverse`, { date: '2026-01-31' }).expect(409);

      await A.post(`/ledger/fx-revaluation/${entry.id}/cancel`).expect(200);
      const reopened = (await A.get(`/ledger/fx-revaluation?periodId=${janId}`).expect(200)).body;
      expect(reopened).toMatchObject({ postedEntryId: null, totalGain: '165000.00' });
      await A.post(`/ledger/fx-revaluation/${entry.id}/cancel`).expect(409);
    });

    it('refuses to post when a rate is missing', async () => {
      await A.patch(`/ledger/accounts/${a('1102')}`, { currency: 'CNY' }).expect(200);
      await postEntry('2026-01-10', [{ ...line(a('1102'), '4800.00', '0'), currency: 'CNY', amountCurrency: '10.00' }, line(a('6101'), '0', '4800.00')]);
      const p = (await A.get(`/ledger/fx-revaluation?periodId=${janId}`).expect(200)).body;
      expect(p.missingRates).toEqual(['CNY']);
      const res = await A.post('/ledger/fx-revaluation', { periodId: janId }).expect(400);
      expect(JSON.stringify(res.body)).toContain('CNY');
    });
  });
});
