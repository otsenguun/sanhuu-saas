import { sql } from 'drizzle-orm';
import { accountIds, type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createDashboardTestApp } from './dashboard-test-app';
import { createPartyPartner, destroyInvoicingTestApp } from '../invoicing/invoicing-test-app';

jest.setTimeout(90_000);

const D = '2026-06-20';

describe('Dashboard (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let A: Client;
  let a: (code: string) => string;
  let cashAcc: { id: string; accountId: string };
  let bankAcc: { id: string; accountId: string };
  let P1: string;
  let P2: string;
  let P3: string;

  const invoice = async (kind: 'sales' | 'purchase', partnerId: string, date: string, dueDate: string, amount: string, code: string, post = true) => {
    const inv = (
      await A.post(`/invoicing/${kind}-invoices`, {
        partnerId,
        date,
        dueDate,
        lines: [{ description: 'Мөр', accountId: a(code), quantity: '1', unitPrice: amount, vatTreatment: 'none' }],
      }).expect(201)
    ).body;
    if (post) await A.post(`/invoicing/${kind}-invoices/${inv.id}/post`).expect(200);
    return inv.id as string;
  };
  const entry = async (date: string, debitAccountId: string, creditAccountId: string, amount: string, post = true) => {
    const e = (
      await A.post('/ledger/journal-entries', {
        date,
        description: 'Бичилт',
        lines: [
          { accountId: debitAccountId, debit: amount, credit: '0' },
          { accountId: creditAccountId, debit: '0', credit: amount },
        ],
      }).expect(201)
    ).body;
    if (post) await A.post(`/ledger/journal-entries/${e.id}/post`).expect(200);
    return e.id as string;
  };
  const cashDoc = async (type: 'receipt' | 'payment', partnerId: string, date: string, amount: string, counter: string, post = true) => {
    const d = (
      await A.post('/treasury/documents', { type, cashBankAccountId: cashAcc.id, date, counterAccountId: a(counter), partnerId, amount, description: 'Баримт' }).expect(201)
    ).body;
    if (post) await A.post(`/treasury/documents/${d.id}/post`).expect(200);
  };

  beforeAll(async () => {
    ctx = await createDashboardTestApp();
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'А ХХК' });
    A = client(ctx, companyA);
    a = await accountIds(A);
    const accs = (await A.get('/treasury/accounts').expect(200)).body as { id: string; accountId: string; kind: string }[];
    cashAcc = accs.find((x) => x.kind === 'cash')!;
    bankAcc = accs.find((x) => x.kind === 'bank')!;
    P1 = await createPartyPartner(ctx, companyA, { name: 'Алтан ХХК' });
    P2 = await createPartyPartner(ctx, companyA, { name: 'Бат ХХК' });
    P3 = await createPartyPartner(ctx, companyA, { name: 'Нийлүүлэгч ХХК', customer: false, supplier: true });

    await invoice('sales', P1, '2026-06-05', '2026-06-30', '1000.00', '6101');
    await invoice('sales', P2, '2026-05-10', '2026-05-31', '400.00', '6101');
    await invoice('purchase', P3, '2026-06-08', '2026-07-31', '300.00', '7303');
    await cashDoc('receipt', P1, '2026-06-10', '200.00', '1201');
    await cashDoc('payment', P3, '2026-06-12', '50.00', '3101');
    await entry('2026-06-15', bankAcc.accountId, cashAcc.accountId, '100.00'); // касс -> харилцах шилжүүлэг
    await entry('2026-06-18', a('7303'), cashAcc.accountId, '80.00'); // гар зардал
    const closing = await entry('2026-06-19', a('6101'), a('7303'), '500.00');
    await ctx.db.withTenant(companyA, (tx) => tx.execute(sql`update ledger.journal_entries set source = 'closing' where id = ${closing}`));
    // ноорогууд
    await entry('2026-06-20', a('7303'), cashAcc.accountId, '10.00', false);
    await invoice('sales', P1, '2026-06-20', '2026-06-30', '10.00', '6101', false);
    await cashDoc('receipt', P1, '2026-06-20', '5.00', '1201', false);
  });

  afterAll(() => destroyInvoicingTestApp(ctx));

  it('computes the dashboard figures', async () => {
    const r = (await A.get(`/dashboard?date=${D}`).expect(200)).body;
    expect(r.date).toBe(D);
    expect(r.pnl.month).toEqual({ revenue: '1000.00', expense: '380.00', profit: '620.00' });
    expect(r.pnl.prevMonth).toEqual({ revenue: '400.00', expense: '0.00', profit: '400.00' });
    expect(r.pnl.ytd).toEqual({ revenue: '1400.00', expense: '380.00', profit: '1020.00' });
    expect(r.trend).toHaveLength(12);
    expect(r.trend[11]).toEqual({ period: '2026-06', revenue: '1000.00', expense: '380.00', profit: '620.00', cashIn: '200.00', cashOut: '130.00' });
    expect(r.trend[10]).toMatchObject({ period: '2026-05', revenue: '400.00', cashIn: '0.00', cashOut: '0.00' });
    const bal = Object.fromEntries(r.cash.accounts.map((x: { kind: string; balance: string }) => [x.kind, x.balance]));
    expect(bal).toMatchObject({ cash: '-30.00', bank: '100.00' });
    expect(r.cash.total).toBe('70.00');
    expect(r.receivable).toEqual({ outstanding: '1200.00', overdue: '400.00' });
    expect(r.payable).toEqual({ outstanding: '250.00', overdue: '0.00' });
    expect(r.topCustomers.map((x: { name: string; revenue: string }) => [x.name, x.revenue])).toEqual([
      ['Алтан ХХК', '1000.00'],
      ['Бат ХХК', '400.00'],
    ]);
    expect(r.inventoryValue).toBeNull();
    expect(r.tasks).toEqual({ draftJournalEntries: 1, draftInvoices: 1, draftCashDocuments: 1, newBankLines: 0, overdueInvoices: 1, openPastPeriods: 5, dueRecurringEntries: 0 });
  });

  it('validates the date query', async () => {
    await A.get('/dashboard?date=bad').expect(400);
  });
});
