import { StatementsModule } from '../../src/modules/statements/statements.module';
import { type Client, client, createCompany, createLedgerTestApp, destroyLedgerTestApp, type LedgerTestContext, line } from './ledger-test-app';

jest.setTimeout(90_000);

interface Row {
  code: string;
  current: string | null;
  comparative: string | null;
}

describe('Iteration 12: cash flow (direct method) & changes in equity (e2e)', () => {
  let ctx: LedgerTestContext;
  let A: Client;
  let byLine: (lineCode: string, nth?: number) => string;

  const post = async (date: string, lines: object[]) => {
    const d = (await A.post('/ledger/journal-entries', { date, description: 'Гүйлгээ', lines }).expect(201)).body;
    await A.post(`/ledger/journal-entries/${d.id}/post`).expect(200);
  };

  beforeAll(async () => {
    ctx = await createLedgerTestApp({ imports: [StatementsModule] });
    const companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'МГТ ХХК' });
    A = client(ctx, companyId);
    const mapping = (await A.get('/statements/account-mapping').expect(200)).body as {
      accounts: { accountId: string; isGroup: boolean; lineCode: string | null }[];
    };
    byLine = (lineCode, nth = 0) => mapping.accounts.filter((a) => !a.isGroup && a.lineCode === lineCode)[nth].accountId;

    const cash = byLine('BS_CASH', 0);
    const bank = byLine('BS_CASH', 1);
    await post('2026-03-02', [line(cash, '1000.00', '0'), line(byLine('IS_REVENUE'), '0', '1000.00')]);
    await post('2026-03-03', [line(byLine('BS_TRADE_RECEIVABLES'), '500.00', '0'), line(byLine('IS_REVENUE'), '0', '500.00')]);
    await post('2026-03-10', [line(bank, '500.00', '0'), line(byLine('BS_TRADE_RECEIVABLES'), '0', '500.00')]);
    await post('2026-03-15', [line(byLine('BS_WAGES_PAYABLE'), '300.00', '0'), line(cash, '0', '300.00')]);
    await post('2026-03-16', [line(byLine('BS_PPE'), '2000.00', '0'), line(bank, '0', '2000.00')]);
    await post('2026-03-20', [line(bank, '5000.00', '0'), line(byLine('BS_SHORT_TERM_BORROWINGS'), '0', '5000.00')]);
    await post('2026-03-25', [line(bank, '100.00', '0'), line(cash, '0', '100.00')]); // касс → харилцах: гүйлгээ биш
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  it('classifies cash movements by counter account and reconciles to the cash balance', async () => {
    const r = (await A.get('/statements/cash-flow?from=2026-03-01&to=2026-03-31').expect(200)).body as {
      rows: Row[];
      openingCash: { current: string };
      closingCash: { current: string };
      netChange: { current: string };
      balanced: boolean;
      comparativeFrom: string;
    };
    const v = (code: string) => r.rows.find((x) => x.code === code)!.current;
    expect(v('CF_OP_IN_SALES')).toBe('1500.00');
    expect(v('CF_OP_OUT_EMPLOYEES')).toBe('300.00');
    expect(v('CF_OP_NET')).toBe('1200.00');
    expect(v('CF_INV_OUT_PPE')).toBe('2000.00');
    expect(v('CF_INV_NET')).toBe('-2000.00');
    expect(v('CF_FIN_IN_BORROWINGS')).toBe('5000.00');
    expect(v('CF_OP_IN_OTHER')).toBe('0.00');
    expect(r).toMatchObject({ balanced: true, comparativeFrom: '2026-02-01' });
    expect(r.openingCash.current).toBe('0.00');
    expect(r.netChange.current).toBe('4200.00');
    expect(r.closingCash.current).toBe('4200.00');
  });

  it('uses the period opening balance for later periods', async () => {
    const r = (await A.get('/statements/cash-flow?from=2026-04-01&to=2026-04-30').expect(200)).body;
    expect(r.openingCash.current).toBe('4200.00');
    expect(r.closingCash.current).toBe('4200.00');
    expect(r.balanced).toBe(true);
  });

  it('changes in equity: opening, profit for the period, other movements, closing', async () => {
    await post('2026-05-05', [line(byLine('BS_CASH', 1), '10000.00', '0'), line(byLine('BS_SHARE_CAPITAL'), '0', '10000.00')]);
    const r = (await A.get('/statements/equity-changes?from=2026-01-01&to=2026-05-31').expect(200)).body as {
      columns: { code: string }[];
      rows: { key: string; amounts: string[]; total: string }[];
    };
    const col = (code: string) => r.columns.findIndex((c) => c.code === code);
    const row = (key: string) => r.rows.find((x) => x.key === key)!;
    expect(row('opening').total).toBe('0.00');
    expect(row('profit').amounts[col('BS_RETAINED_EARNINGS')]).toBe('1500.00');
    expect(row('other').amounts[col('BS_SHARE_CAPITAL')]).toBe('10000.00');
    expect(row('other').amounts[col('BS_RETAINED_EARNINGS')]).toBe('0.00');
    expect(row('closing').total).toBe('11500.00');

    const may = (await A.get('/statements/cash-flow?from=2026-05-01&to=2026-05-31').expect(200)).body;
    expect(may.rows.find((x: { code: string }) => x.code === 'CF_FIN_IN_SHARES').current).toBe('10000.00');
  });
});
