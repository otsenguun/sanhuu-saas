import { sql } from 'drizzle-orm';
import { DashboardService } from '../../src/modules/dashboard/dashboard.service';
import { OVERVIEW_ROW_ERROR } from '../../src/modules/dashboard/companies-overview.service';
import { createPartyPartner } from '../invoicing/invoicing-test-app';
import { api, createCompanyApi, createPracticeTestApp, destroyPracticeTestApp, type PracticeTestContext, registerUser, type TestUser } from './practice-test-app';

jest.setTimeout(120_000);

const D = '2026-06-20';

describe('Companies overview (e2e)', () => {
  let ctx: PracticeTestContext;
  let U: TestUser; // 3 компанид гишүүн
  let V: TestUser; // C-г эзэмшинэ, D-г ганцаараа эзэмшинэ
  let A: string;
  let B: string;
  let C: string;
  let X: string; // U гишүүн БИШ

  const accounts = async (u: TestUser, company: string) => {
    const accs = (await api(ctx, u, company).get('/ledger/accounts').expect(200)).body as { id: string; code: string }[];
    const cash = ((await api(ctx, u, company).get('/treasury/accounts').expect(200)).body as { id: string; accountId: string; kind: string }[]).find((x) => x.kind === 'cash')!;
    return { a: (code: string) => accs.find((x) => x.code === code)!.id, cash };
  };
  const entry = async (u: TestUser, company: string, date: string, debit: string, credit: string, amount: string, post = true) => {
    const c = api(ctx, u, company);
    const e = (
      await c
        .post('/ledger/journal-entries', {
          date,
          description: 'Бичилт',
          lines: [
            { accountId: debit, debit: amount, credit: '0' },
            { accountId: credit, debit: '0', credit: amount },
          ],
        })
        .expect(201)
    ).body;
    if (post) await c.post(`/ledger/journal-entries/${e.id}/post`).expect(200);
  };

  beforeAll(async () => {
    ctx = await createPracticeTestApp();
    U = await registerUser(ctx, 'practice-u');
    V = await registerUser(ctx, 'practice-v');
    ctx.userId = U.id;
    // нэрээр эрэмбэлэгдэх тул Latin нэр
    C = await createCompanyApi(ctx, V, 'Practice Charlie');
    X = await createCompanyApi(ctx, V, 'Practice Xeno');
    A = await createCompanyApi(ctx, U, 'Practice Alpha');
    B = await createCompanyApi(ctx, U, 'Practice Bravo');
    await ctx.db.db.execute(sql`insert into platform.company_users (company_id, user_id, role) values (${C}, ${U.id}, 'accountant')`);

    // A: орлого 1000, зардал 300 (cash), борлуулалтын нэхэмжлэх 500 (хугацаа хэтэрсэн), ноорог бичилт
    const a = await accounts(U, A);
    await entry(U, A, '2026-06-05', a.cash.accountId, a.a('6101'), '1000.00');
    await entry(U, A, '2026-06-08', a.a('7303'), a.cash.accountId, '300.00');
    await entry(U, A, '2026-06-09', a.a('7303'), a.cash.accountId, '7.00', false);
    const p = await createPartyPartner(ctx, A, { name: 'Алтан ХХК' });
    const inv = (
      await api(ctx, U, A)
        .post('/invoicing/sales-invoices', {
          partnerId: p,
          date: '2026-05-10',
          dueDate: '2026-05-31',
          lines: [{ description: 'Мөр', accountId: a.a('6101'), quantity: '1', unitPrice: '500.00', vatTreatment: 'none' }],
        })
        .expect(201)
    ).body;
    await api(ctx, U, A).post(`/invoicing/sales-invoices/${inv.id}/post`).expect(200);
    await ctx.db.withTenant(A, (tx) => tx.execute(sql`update ledger.fiscal_periods set status = 'closed' where company_id = ${A} and year = 2026 and month in (3, 4)`));

    // B: өөр өгөгдөл — орлого 200, харилцахын зардал 50
    const b = await accounts(U, B);
    await entry(U, B, '2026-06-02', b.cash.accountId, b.a('6101'), '200.00');
    await entry(U, B, '2026-06-03', b.a('7303'), b.cash.accountId, '50.00');
    // X: гадны компани, мөн өгөгдөлтэй
    const x = await accounts(V, X);
    await entry(V, X, '2026-06-02', x.cash.accountId, x.a('6101'), '999.00');
  });

  afterAll(() => destroyPracticeTestApp(ctx));

  const overview = (u: TestUser | null, qs = '', company?: string) => api(ctx, u, company).get(`/companies/overview${qs}`);

  it('returns only the user\'s member companies, sorted by name, with role per company', async () => {
    const r = (await overview(U, `?date=${D}`).expect(200)).body;
    expect(r.date).toBe(D);
    expect(r.truncated).toBe(false);
    expect(r.rows.map((x: { company: { name: string } }) => x.company.name)).toEqual(['Practice Alpha', 'Practice Bravo', 'Practice Charlie']);
    expect(r.rows.map((x: { company: { role: string } }) => x.company.role)).toEqual(['owner', 'owner', 'accountant']);
    expect(r.rows.some((x: { company: { id: string } }) => x.company.id === X)).toBe(false);
    expect(JSON.stringify(r)).not.toContain(X);
  });

  it('computes correct figures per company, consistent with /api/dashboard', async () => {
    const r = (await overview(U, `?date=${D}`).expect(200)).body;
    const byId = Object.fromEntries(r.rows.map((x: { company: { id: string } }) => [x.company.id, x]));
    const a = byId[A];
    expect(a.error).toBeNull();
    expect(a.metrics.cash).toBe('700.00');
    expect(a.metrics.monthProfit).toBe('700.00');
    expect(a.metrics.receivable).toEqual({ outstanding: '500.00', overdue: '500.00' });
    expect(a.metrics.tasks.draftJournalEntries).toBe(1);
    expect(a.metrics.lastClosedPeriod).toEqual({ year: 2026, month: 4 });
    const b = byId[B];
    expect(b.metrics.cash).toBe('150.00');
    expect(b.metrics.monthProfit).toBe('150.00');
    expect(b.metrics.receivable).toEqual({ outstanding: '0.00', overdue: '0.00' });
    expect(b.metrics.lastClosedPeriod).toBeNull();
    expect(byId[C].metrics.cash).toBe('0.00');

    for (const [id, owner] of [[A, U], [B, U], [C, U]] as const) {
      const d = (await api(ctx, owner, id).get(`/dashboard?date=${D}`).expect(200)).body;
      const m = byId[id].metrics;
      expect(m.cash).toBe(d.cash.total);
      expect(m.receivable).toEqual(d.receivable);
      expect(m.payable).toEqual(d.payable);
      expect(m.monthProfit).toBe(d.pnl.month.profit);
      expect(m.tasks).toEqual(d.tasks);
    }
  });

  it('reports the subscription like /api/billing/subscription', async () => {
    const r = (await overview(U, `?date=${D}`).expect(200)).body;
    for (const row of r.rows) {
      const info = (await api(ctx, U, row.company.id).get('/billing/subscription').expect(200)).body;
      expect(row.subscription).toEqual({ status: info.subscription.status, planName: info.subscription.plan.name, daysLeft: info.daysLeft });
    }
    expect(r.rows[0].subscription.status).toBe('trialing');
  });

  it('honours the date parameter and defaults to today', async () => {
    const early = (await overview(U, '?date=2026-05-20').expect(200)).body;
    expect(early.date).toBe('2026-05-20');
    const a = early.rows.find((x: { company: { id: string } }) => x.company.id === A);
    expect(a.metrics.cash).toBe('0.00');
    expect(a.metrics.monthProfit).toBe('500.00'); // 5-р сарын нэхэмжлэх (06-ын бичилтгүй)
    expect(a.metrics.receivable).toEqual({ outstanding: '500.00', overdue: '0.00' });
    const def = (await overview(U).expect(200)).body;
    expect(def.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('rejects an invalid date', async () => {
    await overview(U, '?date=bad').expect(400);
    await overview(U, '?date=2026-02-31').expect(400);
  });

  it('needs no X-Company-Id; a stray header does not change the result', async () => {
    const without = (await overview(U, `?date=${D}`).expect(200)).body;
    const withHeader = (await overview(U, `?date=${D}`, X).expect(200)).body;
    expect(withHeader).toEqual(without);
  });

  it('401 without a token', async () => {
    await overview(null, `?date=${D}`).expect(401);
  });

  it('a user without memberships gets an empty list', async () => {
    const W = await registerUser(ctx, 'practice-w');
    const r = (await overview(W, `?date=${D}`).expect(200)).body;
    expect(r).toEqual({ date: D, rows: [], truncated: false });
  });

  it('keeps /companies/:id working and never captures "overview"', async () => {
    const one = (await api(ctx, U).get(`/companies/${A}`).expect(200)).body;
    expect(one).toMatchObject({ id: A, name: 'Practice Alpha', role: 'owner' });
    await api(ctx, U).get(`/companies/${X}`).expect(403); // гишүүн биш
    await api(ctx, U).get('/companies/not-a-uuid').expect(400); // :id шалгалт хэвээр
    const list = (await api(ctx, U).get('/companies').expect(200)).body;
    expect(list).toHaveLength(3);
    const ov = await overview(U, `?date=${D}`).expect(200);
    expect(ov.body.rows).toHaveLength(3); // :id-ийн 400/403 биш, overview-ийн хариу
    expect(ov.body).not.toHaveProperty('message');
  });

  it('a failing company yields a row with null metrics and a message, others stay intact', async () => {
    const dash = ctx.app.get(DashboardService);
    const real = dash.metricsIn.bind(dash);
    const spy = jest.spyOn(dash, 'metricsIn').mockImplementation(async (tx, companyId, date) => {
      if (companyId === B) throw new Error('boom');
      return real(tx, companyId, date);
    });
    try {
      const r = (await overview(U, `?date=${D}`).expect(200)).body;
      const rows = Object.fromEntries(r.rows.map((x: { company: { id: string } }) => [x.company.id, x]));
      expect(rows[B]).toMatchObject({ metrics: null, subscription: null, error: OVERVIEW_ROW_ERROR });
      expect(rows[A].metrics.cash).toBe('700.00');
      expect(rows[A].error).toBeNull();
      expect(rows[C].error).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
