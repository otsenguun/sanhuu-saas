import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createPayrollTestApp, destroyPayrollTestApp } from './payroll-test-app';

interface RunLine {
  employeeId: string;
  employeeCode: string;
  advance: string;
  net: string;
}

describe('Payroll advances', () => {
  let ctx: LedgerTestContext;
  let companyId: string;
  let A: Client;
  let eA: string;
  let eB: string;
  let bankId: string;
  let cashId: string;
  let bankCode: string;
  let advId: string;
  let runId: string;
  let seq = 0;

  beforeAll(async () => {
    ctx = await createPayrollTestApp();
    companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Урьдчилгаа ХХК' });
    A = client(ctx, companyId);
    eA = await insertEmployee('A1', '2020-01-01');
    eB = await insertEmployee('B1', '2020-01-01');
    await insertEmployee('L1', '2026-04-10'); // March-д ажиллаагүй
    const bank = await linkCashBank('bank', 'Харилцах данс (төгрөг)', 'Хаан банк');
    bankId = bank.id;
    bankCode = bank.code;
    cashId = (await linkCashBank('cash', 'Касс (төгрөг)', 'Кассын данс')).id;
  });
  afterAll(() => destroyPayrollTestApp(ctx));

  async function insertEmployee(code: string, hire: string) {
    const id = randomUUID();
    const n = ++seq;
    await ctx.db.withTenant(companyId, (tx) =>
      tx.execute(
        sql`insert into payroll.employees (id, company_id, code, last_name, first_name, registration_number, hire_date, base_salary)
            values (${id}, ${companyId}, ${code}, 'Овог', ${'Нэр' + n}, ${'АА1000000' + n}, ${hire}, '1000000.00')`,
      ),
    );
    return id;
  }
  async function linkCashBank(kind: 'cash' | 'bank', accountName: string, name: string) {
    const r = await ctx.db.withTenant(companyId, async (tx) => {
      const acc = (await tx.execute(sql`select id, code from ledger.accounts where company_id = ${companyId} and name = ${accountName} limit 1`)).rows[0] as { id: string; code: string };
      const id = randomUUID();
      await tx.execute(
        sql`insert into treasury.cash_bank_accounts (id, company_id, kind, name, account_id) values (${id}, ${companyId}, ${kind}, ${name}, ${acc.id})`,
      );
      return { id, code: acc.code };
    });
    return r;
  }
  async function entryLines(entryId: string) {
    const r = await ctx.db.withTenant(companyId, (tx) =>
      tx.execute(
        sql`select a.code, l.debit::text as debit, l.credit::text as credit from ledger.journal_lines l join ledger.accounts a on a.id = l.account_id where l.entry_id = ${entryId} order by a.code, l.debit, l.credit`,
      ),
    );
    return r.rows as { code: string; debit: string; credit: string }[];
  }
  const body = (over: Record<string, unknown> = {}) => ({
    date: '2026-03-10',
    year: 2026,
    month: 3,
    cashBankAccountId: bankId,
    description: null,
    lines: [
      { employeeId: eA, amount: '200000.00' },
      { employeeId: eB, amount: '100000.00' },
    ],
    ...over,
  });
  const lineOf = (run: { lines: RunLine[] }, id: string) => run.lines.find((l) => l.employeeId === id)!;

  it('settings expose advanceAccount (default 3201)', async () => {
    const s = (await A.get('/payroll/settings').expect(200)).body;
    expect(s.advanceAccount.code).toBe('3201');
  });

  it('create: journal Dt 3201 per employee / Kt bank; draft run line picks up advance', async () => {
    const run = (await A.post('/payroll/runs', { year: 2026, month: 3 }).expect(201)).body;
    runId = run.id;
    expect(lineOf(run, eA).advance).toBe('0.00');
    expect(lineOf(run, eA).net).toBe('814500.00');

    const adv = (await A.post('/payroll/advances', body()).expect(201)).body;
    advId = adv.id;
    expect(adv).toMatchObject({ status: 'posted', employeeCount: 2, total: '300000.00', year: 2026, month: 3 });
    expect(adv.cashBankAccount).toMatchObject({ id: bankId, kind: 'bank' });
    expect(adv.lines.map((l: { amount: string }) => l.amount)).toEqual(['200000.00', '100000.00']);
    const jl = await entryLines(adv.journalEntryId);
    expect(jl).toEqual(
      [
        { code: '3201', debit: '100000.00', credit: '0.00' },
        { code: '3201', debit: '200000.00', credit: '0.00' },
        { code: bankCode, debit: '0.00', credit: '300000.00' },
      ].sort((a, b) => a.code.localeCompare(b.code)),
    );

    const r = (await A.get(`/payroll/runs/${runId}`).expect(200)).body;
    expect(lineOf(r, eA)).toMatchObject({ advance: '200000.00', net: '614500.00' });
    expect(lineOf(r, eB)).toMatchObject({ advance: '100000.00', net: '714500.00' });
    expect(r.totals.advance).toBe('300000.00');

    // refresh keeps / re-reads advance; line edit re-reads it too
    const rf = (await A.post(`/payroll/runs/${runId}/refresh`).expect(200)).body;
    expect(lineOf(rf, eA).advance).toBe('200000.00');
    const l = (rf.lines as (RunLine & { id: string })[]).find((x) => x.employeeId === eA)!;
    const up = (
      await A.put(`/payroll/runs/${runId}/lines/${l.id}`, { workedDays: '22', otherDeductions: '10000.00', note: null }).expect(200)
    ).body;
    expect(lineOf(up, eA)).toMatchObject({ advance: '200000.00', net: '604500.00' });

    const list = (await A.get('/payroll/advances?year=2026&month=3').expect(200)).body;
    expect(list).toHaveLength(1);
    expect((await A.get(`/payroll/advances?employeeId=${randomUUID()}`).expect(200)).body).toHaveLength(0);
    expect((await A.get(`/payroll/advances/${advId}`).expect(200)).body.lines).toHaveLength(2);
  });

  it('validations: duplicate, date, employee, cash, negative net (rolled back), roles', async () => {
    await A.post('/payroll/advances', body({ lines: [{ employeeId: eA, amount: '1.00' }, { employeeId: eA, amount: '2.00' }] })).expect(400);
    await A.post('/payroll/advances', body({ date: '2026-04-01' })).expect(400);
    await A.post('/payroll/advances', body({ lines: [{ employeeId: randomUUID(), amount: '1.00' }] })).expect(400);
    const lateEmp = (await ctx.db.withTenant(companyId, (tx) => tx.execute(sql`select id from payroll.employees where company_id = ${companyId} and code = 'L1'`))).rows[0] as { id: string };
    await A.post('/payroll/advances', body({ lines: [{ employeeId: lateEmp.id, amount: '1.00' }] })).expect(400);
    await A.post('/payroll/advances', body({ cashBankAccountId: randomUUID() })).expect(400);
    await A.post('/payroll/advances', body({ cashBankAccountId: cashId })).expect(400); // касс үлдэгдэлгүй
    // A: net 604_500 (after otherDeductions) → +700_000 advance makes it negative
    await A.post('/payroll/advances', body({ lines: [{ employeeId: eA, amount: '700000.00' }] })).expect(400);
    expect((await A.get('/payroll/advances?year=2026&month=3').expect(200)).body).toHaveLength(1);
    const r = (await A.get(`/payroll/runs/${runId}`).expect(200)).body;
    expect(lineOf(r, eA).advance).toBe('200000.00');

    await client(ctx, companyId, 'viewer').post('/payroll/advances', body()).expect(403);
    await client(ctx, companyId, 'viewer').get('/payroll/advances').expect(200);
    await client(ctx, companyId, 'viewer').post(`/payroll/advances/${advId}/cancel`, {}).expect(403);
  });

  it('post run credits advanceAccount (merged with 3201); posted month blocks create/cancel', async () => {
    const r = (await A.post(`/payroll/runs/${runId}/post`).expect(200)).body;
    const jl = await entryLines(r.journalEntryId);
    const c3201 = jl.filter((x) => x.code === '3201');
    expect(c3201).toHaveLength(1);
    // net (604500 + 714500) + advance 300000
    expect(c3201[0]).toEqual({ code: '3201', debit: '0.00', credit: '1619000.00' });
    expect(jl.find((x) => x.code === '1701')).toEqual({ code: '1701', debit: '0.00', credit: '10000.00' });

    await A.post('/payroll/advances', body()).expect(409);
    await A.post(`/payroll/advances/${advId}/cancel`, {}).expect(409);

    // posted snapshot survives
    await A.post(`/payroll/runs/${runId}/cancel`).expect(200);
  });

  it('cancel: journal reversed, draft line advance back to 0; double cancel 409; closed period 409', async () => {
    const run = (await A.get('/payroll/runs').expect(200)).body.find((x: { status: string }) => x.status !== 'cancelled');
    expect(run).toBeUndefined();
    const n = (await A.post('/payroll/runs', { year: 2026, month: 3 }).expect(201)).body;
    expect(lineOf(n, eA).advance).toBe('200000.00');

    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    const mar = periods.find((p) => p.month === 3)!;
    await A.post(`/ledger/periods/${mar.id}/close`).expect(200);
    await A.post(`/payroll/advances/${advId}/cancel`, {}).expect(409);
    await A.post('/payroll/advances', body()).expect(409);
    await A.post(`/ledger/periods/${mar.id}/reopen`).expect(200);

    const c = (await A.post(`/payroll/advances/${advId}/cancel`, {}).expect(200)).body;
    expect(c.status).toBe('cancelled');
    const rev = await entryLines(c.reversalEntryId);
    expect(rev.find((x) => x.code === bankCode)).toEqual({ code: bankCode, debit: '300000.00', credit: '0.00' });
    const r = (await A.get(`/payroll/runs/${n.id}`).expect(200)).body;
    expect(lineOf(r, eA)).toMatchObject({ advance: '0.00', net: '814500.00' });
    expect(r.totals.advance).toBe('0.00');
    await A.post(`/payroll/advances/${advId}/cancel`, {}).expect(409);
    await A.get(`/payroll/advances/${randomUUID()}`).expect(404);
  });

  it('advanceAccountId on PUT settings: optional (kept), validated', async () => {
    const s = (await A.get('/payroll/settings').expect(200)).body;
    const put = {
      salaryExpenseAccountId: s.salaryExpenseAccount.id,
      employerNdshExpenseAccountId: s.employerNdshExpenseAccount.id,
      salaryPayableAccountId: s.salaryPayableAccount.id,
      ndshPayableAccountId: s.ndshPayableAccount.id,
      pitPayableAccountId: s.pitPayableAccount.id,
      deductionAccountId: s.deductionAccount.id,
      accidentRate: '0.5',
    };
    expect((await A.put('/payroll/settings', put).expect(200)).body.advanceAccount.code).toBe('3201');
    await A.put('/payroll/settings', { ...put, advanceAccountId: randomUUID() }).expect(400);
    const other = (await A.put('/payroll/settings', { ...put, advanceAccountId: s.ndshPayableAccount.id }).expect(200)).body;
    expect(other.advanceAccount.code).toBe('3202');
    await A.put('/payroll/settings', { ...put, advanceAccountId: s.salaryPayableAccount.id }).expect(200);
  });
});
