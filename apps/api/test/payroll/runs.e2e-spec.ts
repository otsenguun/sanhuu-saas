import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createPayrollTestApp, destroyPayrollTestApp } from './payroll-test-app';

interface Line {
  id: string;
  employeeId: string;
  employeeCode: string;
  workedDays: string;
  earned: string;
  gross: string;
  employeeNdsh: string;
  employerNdsh: string;
  pit: string;
  pitCredit: string;
  net: string;
}

describe('Payroll runs', () => {
  let ctx: LedgerTestContext;
  let companyId: string;
  let A: Client;
  let seq = 0;

  beforeAll(async () => {
    ctx = await createPayrollTestApp();
    companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Цалин ХХК' });
    A = client(ctx, companyId);
  });
  afterAll(() => destroyPayrollTestApp(ctx));

  async function insertEmployee(over: { code: string; hire: string; term?: string | null; salary: string; active?: boolean; insured?: boolean }) {
    const id = randomUUID();
    const n = ++seq;
    await ctx.db.withTenant(companyId, (tx) =>
      tx.execute(
        sql`insert into payroll.employees (id, company_id, code, last_name, first_name, registration_number, hire_date, termination_date, base_salary, is_active, ndsh_insured)
            values (${id}, ${companyId}, ${over.code}, 'Овог', ${'Нэр' + n}, ${'АА0000000' + n}, ${over.hire}, ${over.term ?? null}, ${over.salary}, ${over.active ?? true}, ${over.insured ?? true})`,
      ),
    );
    return id;
  }
  async function entryLines(entryId: string) {
    const r = await ctx.db.withTenant(companyId, (tx) =>
      tx.execute(
        sql`select a.code, l.debit::text as debit, l.credit::text as credit from ledger.journal_lines l join ledger.accounts a on a.id = l.account_id where l.entry_id = ${entryId} order by a.code`,
      ),
    );
    return r.rows as { code: string; debit: string; credit: string }[];
  }
  const lineBody = (over: Record<string, unknown>) => ({ workedDays: '22', overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', otherDeductions: '0.00', note: null, ...over });

  let e1: string;
  let e2: string;
  let runId: string;
  let lines: Line[];

  it('create: eligible employees only, mid-month hire prorated, totals', async () => {
    e1 = await insertEmployee({ code: 'E1', hire: '2020-01-01', salary: '1000000.00' });
    e2 = await insertEmployee({ code: 'E2', hire: '2026-01-15', salary: '1100000.00' });
    await insertEmployee({ code: 'E3', hire: '2026-02-01', salary: '900000.00' });
    await insertEmployee({ code: 'E4', hire: '2020-01-01', term: '2025-12-31', salary: '900000.00' });
    await insertEmployee({ code: 'E5', hire: '2020-01-01', salary: '900000.00', active: false });
    await insertEmployee({ code: 'E6', hire: '2020-01-01', term: '2026-01-31', salary: '800000.00', insured: false });

    await A.post('/payroll/runs', { year: 2026, month: 1 }).expect(201).then((r) => {
      runId = r.body.id;
      lines = r.body.lines;
      expect(r.body.status).toBe('draft');
      expect(r.body.scheduledDays).toBe(22);
      expect(r.body.insuredTypes.map((t: { code: string }) => t.code)).toEqual(['01001']);
      expect(r.body.parameters.minimumWage).toBe('792000.00');
    });
    expect(lines.map((l) => l.employeeCode)).toEqual(['E1', 'E2', 'E6']);
    const l1 = lines[0];
    expect([l1.workedDays, l1.gross, l1.employeeNdsh, l1.employerNdsh, l1.pitCredit, l1.pit, l1.net]).toEqual([
      '22.00', '1000000.00', '115000.00', '125000.00', '18000.00', '70500.00', '814500.00',
    ]);
    const l2 = lines[1];
    expect([l2.workedDays, l2.earned, l2.net]).toEqual(['12.00', '600000.00', '495900.00']);
    const l6 = lines[2];
    expect([l6.employeeNdsh, l6.employerNdsh]).toEqual(['0.00', '0.00']);

    await A.post('/payroll/runs', { year: 2026, month: 1 }).expect(409);
    const list = (await A.get('/payroll/runs').expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0].employeeCount).toBe(3);
  });

  it('edit line: bonus/otherDeductions recalculated; net < 0 -> 400; worked days > scheduled -> 400', async () => {
    const l = lines.find((x) => x.employeeCode === 'E1')!;
    const r = (await A.put(`/payroll/runs/${runId}/lines/${l.id}`, lineBody({ bonus: '200000.00', otherDeductions: '50000.00', note: 'Шагнал' })).expect(200)).body;
    const u = r.lines.find((x: Line) => x.employeeCode === 'E1');
    expect([u.gross, u.employeeNdsh, u.employerNdsh, u.pitCredit, u.pit, u.net]).toEqual([
      '1200000.00', '138000.00', '150000.00', '16000.00', '90200.00', '921800.00',
    ]);
    const e2l = lines.find((x) => x.employeeCode === 'E2')!;
    const bad = await A.put(`/payroll/runs/${runId}/lines/${e2l.id}`, lineBody({ workedDays: '12', otherDeductions: '5000000.00' })).expect(400);
    expect(JSON.stringify(bad.body)).toContain('Овог Нэр2');
    await A.put(`/payroll/runs/${runId}/lines/${e2l.id}`, lineBody({ workedDays: '23' })).expect(400);
    await A.put(`/payroll/runs/${runId}/lines/${e2l.id}`, lineBody({ workedDays: '12' })).expect(200);
  });

  it('refresh: adds new, removes ineligible, keeps manual inputs', async () => {
    await ctx.db.withTenant(companyId, async (tx) => {
      await tx.execute(sql`update payroll.employees set is_active = false where company_id = ${companyId} and code = 'E6'`);
      await tx.execute(sql`update payroll.employees set base_salary = '1100000.00' where company_id = ${companyId} and code = 'E1'`);
    });
    const e7 = await insertEmployee({ code: 'E7', hire: '2020-01-01', salary: '500000.00' });
    const r = (await A.post(`/payroll/runs/${runId}/refresh`).expect(200)).body;
    expect(r.lines.map((x: Line) => x.employeeCode)).toEqual(['E1', 'E2', 'E7']);
    const u = r.lines.find((x: Line) => x.employeeCode === 'E1');
    // base 1.1M + bonus 200k = 1.3M gross; otherDeductions 50k kept
    expect(u.gross).toBe('1300000.00');
    expect(r.lines.find((x: Line) => x.employeeCode === 'E7').employeeId).toBe(e7);
    // restore
    await ctx.db.withTenant(companyId, async (tx) => {
      await tx.execute(sql`update payroll.employees set base_salary = '1000000.00' where company_id = ${companyId} and code = 'E1'`);
      await tx.execute(sql`update payroll.employees set is_active = false where company_id = ${companyId} and code = 'E7'`);
    });
    const r2 = (await A.post(`/payroll/runs/${runId}/refresh`).expect(200)).body;
    expect(r2.lines.map((x: Line) => x.employeeCode)).toEqual(['E1', 'E2']);
    expect(r2.lines[0].gross).toBe('1200000.00');
    expect(r2.totals.gross).toBe('1800000.00');
    lines = r2.lines;
  });

  it('roles; post -> exact balanced journal; immutable afterwards; payslip', async () => {
    await client(ctx, companyId, 'viewer').post(`/payroll/runs/${runId}/post`).expect(403);
    await client(ctx, companyId, 'viewer').post('/payroll/runs', { year: 2026, month: 2 }).expect(403);
    await client(ctx, companyId, 'viewer').get('/payroll/runs').expect(200);

    const r = (await A.post(`/payroll/runs/${runId}/post`).expect(200)).body;
    expect(r.status).toBe('posted');
    expect(r.totals).toMatchObject({ gross: '1800000.00', employeeNdsh: '207000.00', employerNdsh: '225000.00', pit: '125300.00', otherDeductions: '50000.00', net: '1417700.00' });
    const jl = await entryLines(r.journalEntryId);
    expect(jl).toEqual([
      { code: '1701', debit: '0.00', credit: '50000.00' },
      { code: '3201', debit: '0.00', credit: '1417700.00' },
      { code: '3202', debit: '0.00', credit: '432000.00' },
      { code: '3303', debit: '0.00', credit: '125300.00' },
      { code: '7301', debit: '1800000.00', credit: '0.00' },
      { code: '7302', debit: '225000.00', credit: '0.00' },
    ]);

    await A.post(`/payroll/runs/${runId}/post`).expect(409);
    await A.post(`/payroll/runs/${runId}/refresh`).expect(409);
    await A.put(`/payroll/runs/${runId}/lines/${lines[0].id}`, lineBody({})).expect(409);
    await A.del(`/payroll/runs/${runId}`).expect(409);
    await A.post('/payroll/runs', { year: 2026, month: 1 }).expect(409);

    const ps = (await A.get(`/payroll/runs/${runId}/payslips/${e1}`).expect(200)).body;
    expect(ps.companyName).toBe('Цалин ХХК');
    expect([ps.year, ps.month, ps.status, ps.line.net]).toEqual([2026, 1, 'posted', '921800.00']);
    await A.get(`/payroll/runs/${runId}/payslips/${randomUUID()}`).expect(404);
  });

  it('cancel -> reversal; new run for the same month allowed; delete draft', async () => {
    const c = (await A.post(`/payroll/runs/${runId}/cancel`).expect(200)).body;
    expect(c.status).toBe('cancelled');
    const rev = await entryLines(c.reversalEntryId);
    expect(rev.find((x) => x.code === '7301')).toEqual({ code: '7301', debit: '0.00', credit: '1800000.00' });
    expect(rev.find((x) => x.code === '3201')).toEqual({ code: '3201', debit: '1417700.00', credit: '0.00' });
    await A.post(`/payroll/runs/${runId}/cancel`).expect(409);

    const n = (await A.post('/payroll/runs', { year: 2026, month: 1 }).expect(201)).body;
    expect(n.id).not.toBe(runId);
    expect(n.lines).toHaveLength(2);
    runId = n.id;
    expect(((await A.get('/payroll/runs').expect(200)).body as unknown[]).length).toBe(2);

    // closed period -> post 409
    const periods = (await A.get('/ledger/periods?year=2026').expect(200)).body as { id: string; month: number }[];
    const jan = periods.find((p) => p.month === 1)!;
    await A.post(`/ledger/periods/${jan.id}/close`).expect(200);
    await A.post(`/payroll/runs/${runId}/post`).expect(409);
    await A.post(`/ledger/periods/${jan.id}/reopen`).expect(200);

    await A.del(`/payroll/runs/${runId}`).expect(204);
    await A.get(`/payroll/runs/${runId}`).expect(404);
  });

  it('post fails with 400 when settings account is missing', async () => {
    await ctx.db.withTenant(companyId, (tx) =>
      tx.execute(sql`update payroll.settings set pit_payable_account_id = null where company_id = ${companyId}`),
    );
    const n = (await A.post('/payroll/runs', { year: 2026, month: 2 }).expect(201)).body;
    const r = await A.post(`/payroll/runs/${n.id}/post`).expect(400);
    expect(JSON.stringify(r.body)).toContain('ХХОАТ');
  });
  it('NDSh by insured type: breakdown, accident override, snapshots, unknown code, refresh', async () => {
    const cid = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'НДШ ХХК' });
    const B = client(ctx, cid);
    let n = 0;
    const emp = async (code: string, type: string, accident: string | null = null, salary = '1500000.00') => {
      const i = ++n;
      await ctx.db.withTenant(cid, (tx) =>
        tx.execute(
          sql`insert into payroll.employees (company_id, code, last_name, first_name, registration_number, hire_date, base_salary, insured_type_code, accident_rate)
              values (${cid}, ${code}, 'Овог', ${'Нэр' + i}, ${'ББ0000000' + i}, '2020-01-01', ${salary}, ${type}, ${accident})`,
        ),
      );
    };
    await emp('N1', '01001');
    await emp('N2', '22011');
    await emp('N3', '01001', '2.5');
    await emp('N4', '02001');
    const r = (await B.post('/payroll/runs', { year: 2026, month: 1 }).expect(201)).body;
    expect(r.insuredTypes.map((t: { code: string }) => t.code)).toEqual(['01001', '02001', '22011']);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const by = (run: any, c: string) => run.lines.find((l: { employeeCode: string }) => l.employeeCode === c);
    const n1 = by(r, 'N1');
    expect([n1.insuredTypeCode, n1.accidentRate, n1.employeeNdsh, n1.employerNdsh]).toEqual(['01001', '0.5', '172500.00', '187500.00']);
    expect(n1.ndshBreakdown).toEqual({
      pension: { employer: '127500.00', employee: '127500.00' },
      benefit: { employer: '15000.00', employee: '12000.00' },
      unemployment: { employer: '7500.00', employee: '3000.00' },
      health: { employer: '30000.00', employee: '30000.00' },
      accident: '7500.00',
    });
    const n2 = by(r, 'N2');
    expect([n2.employeeNdsh, n2.employerNdsh, n2.ndshBreakdown.accident]).toEqual(['12000.00', '22500.00', '7500.00']);
    const n3 = by(r, 'N3');
    expect([n3.accidentRate, n3.ndshBreakdown.accident, n3.employerNdsh]).toEqual(['2.5', '37500.00', '217500.00']);
    const n4 = by(r, 'N4');
    expect([n4.ndshBreakdown.accident, n4.ndshBreakdown.unemployment.employee]).toEqual(['0.00', '0.00']);
    const sum = (k: 'employeeNdsh' | 'employerNdsh') => r.lines.reduce((a: number, l: Record<string, string>) => a + Number(l[k]), 0).toFixed(2);
    expect([r.totals.employeeNdsh, r.totals.employerNdsh]).toEqual([sum('employeeNdsh'), sum('employerNdsh')]);

    // refresh re-resolves: settings default accident rate and employee type changes
    await ctx.db.withTenant(cid, async (tx) => {
      await tx.execute(sql`update payroll.settings set accident_rate = '1.0' where company_id = ${cid}`);
      await tx.execute(sql`update payroll.employees set insured_type_code = '22001' where company_id = ${cid} and code = 'N2'`);
    });
    const f = (await B.post(`/payroll/runs/${r.id}/refresh`).expect(200)).body;
    expect(f.insuredTypes.map((t: { code: string }) => t.code)).toEqual(['01001', '02001', '22001']);
    expect(by(f, 'N1').accidentRate).toBe('1');
    expect(by(f, 'N3').accidentRate).toBe('2.5');
    expect(by(f, 'N2').insuredTypeCode).toBe('22001');
    expect(by(f, 'N2').ndshBreakdown.health.employee).toBe('0.00');

    // unknown code -> 400 naming the employee
    await ctx.db.withTenant(cid, (tx) => tx.execute(sql`update payroll.employees set insured_type_code = '99999' where company_id = ${cid} and code = 'N4'`));
    const bad = await B.post(`/payroll/runs/${r.id}/refresh`).expect(400);
    expect(JSON.stringify(bad.body)).toContain('99999');
    expect(JSON.stringify(bad.body)).toContain('Нэр4');
    await B.del(`/payroll/runs/${r.id}`).expect(204);
    await B.post('/payroll/runs', { year: 2026, month: 2 }).expect(400);
  });
  it('vacation pay: average over 2 posted months, gross/NDSh/PIT, journal balance, endpoint, 400 on excess days', async () => {
    const cid = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Амралт ХХК' });
    const V = client(ctx, cid);
    const empId = randomUUID();
    await ctx.db.withTenant(cid, (tx) =>
      tx.execute(
        sql`insert into payroll.employees (id, company_id, code, last_name, first_name, registration_number, hire_date, base_salary)
            values (${empId}, ${cid}, 'V1', 'Овог', 'Амралт', 'ВВ00000001', '2020-01-01', '1000000.00')`,
      ),
    );
    const avgUrl = (m: number) => `/payroll/employees/${empId}/average-wage?year=2026&month=${m}`;

    // no history -> fallback baseSalary / scheduledDays (Jan 2026 = 22 weekdays; Feb = 20)
    const fb = (await V.get(avgUrl(1)).expect(200)).body;
    expect(fb).toMatchObject({ employeeId: empId, year: 2026, month: 1, months: [], totalWage: '0.00', totalDays: '0', dailyAverage: '45454.55', isFallback: true });
    expect((await V.get(avgUrl(2)).expect(200)).body.dailyAverage).toBe('50000.00');
    await client(ctx, cid, 'viewer').get(avgUrl(1)).expect(200);
    await V.get(`/payroll/employees/${randomUUID()}/average-wage?year=2026&month=1`).expect(404);
    await V.get(`/payroll/employees/${empId}/average-wage?year=2026&month=13`).expect(400);

    // draft runs are not history
    const jan = (await V.post('/payroll/runs', { year: 2026, month: 1 }).expect(201)).body;
    expect((await V.get(avgUrl(2)).expect(200)).body.isFallback).toBe(true);
    await V.post(`/payroll/runs/${jan.id}/post`).expect(200);
    const feb = (await V.post('/payroll/runs', { year: 2026, month: 2 }).expect(201)).body;
    expect(feb.scheduledDays).toBe(20);
    await V.post(`/payroll/runs/${feb.id}/post`).expect(200);

    const mar = (await V.post('/payroll/runs', { year: 2026, month: 3 }).expect(201)).body;
    expect(mar.scheduledDays).toBe(22);
    const l0 = mar.lines[0];
    expect([l0.vacationDays, l0.averageDailyWage, l0.vacationPay, l0.gross]).toEqual(['0', '0.00', '0.00', '1000000.00']);

    // days check: 18 + 5 > 22
    const over = await V.put(`/payroll/runs/${mar.id}/lines/${l0.id}`, lineBody({ workedDays: '18', vacationDays: '5' })).expect(400);
    expect(JSON.stringify(over.body)).toContain('амралтын өдөр');
    await V.put(`/payroll/runs/${mar.id}/lines/${l0.id}`, lineBody({ workedDays: '17', vacationDays: '23' })).expect(400);

    const run = (await V.put(`/payroll/runs/${mar.id}/lines/${l0.id}`, lineBody({ workedDays: '17', vacationDays: '5' })).expect(200)).body;
    const l = run.lines[0];
    // avg = (1,000,000 + 1,000,000) / (22 + 20) = 47619.05 ; vacationPay = 47619.05 x 5 ; earned = 1M x 17/22
    expect([l.vacationDays, l.averageDailyWage, l.vacationPay, l.earned, l.gross]).toEqual(['5', '47619.05', '238095.25', '772727.27', '1010822.52']);
    expect([l.ndshBase, l.employeeNdsh, l.employerNdsh, l.pitBeforeCredit, l.pitCredit, l.pit, l.net]).toEqual([
      '1010822.52', '116244.59', '126352.81', '89457.79', '16000.00', '73457.79', '821120.14',
    ]);
    expect(run.totals.gross).toBe('1010822.52');

    // refresh keeps vacationDays and recomputes
    const rf = (await V.post(`/payroll/runs/${mar.id}/refresh`).expect(200)).body;
    expect([rf.lines[0].vacationDays, rf.lines[0].vacationPay, rf.lines[0].gross]).toEqual(['5', '238095.25', '1010822.52']);

    // endpoint reuses the same averaging
    const aw = (await V.get(avgUrl(3)).expect(200)).body;
    expect(aw).toMatchObject({ totalWage: '2000000.00', totalDays: '42', dailyAverage: '47619.05', isFallback: false });
    expect(aw.months).toEqual([
      { year: 2026, month: 2, wage: '1000000.00', workedDays: '20.00' },
      { year: 2026, month: 1, wage: '1000000.00', workedDays: '22.00' },
    ]);

    // post: vacationPay is inside Dr 7301; entry balances
    const posted = (await V.post(`/payroll/runs/${mar.id}/post`).expect(200)).body;
    const rows = (
      await ctx.db.withTenant(cid, (tx) =>
        tx.execute(
          sql`select a.code, l.debit::text as debit, l.credit::text as credit from ledger.journal_lines l join ledger.accounts a on a.id = l.account_id where l.entry_id = ${posted.journalEntryId} order by a.code`,
        ),
      )
    ).rows as { code: string; debit: string; credit: string }[];
    expect(rows).toEqual([
      { code: '3201', debit: '0.00', credit: '821120.14' },
      { code: '3202', debit: '0.00', credit: '242597.40' },
      { code: '3303', debit: '0.00', credit: '73457.79' },
      { code: '7301', debit: '1010822.52', credit: '0.00' },
      { code: '7302', debit: '126352.81', credit: '0.00' },
    ]);
    const dr = rows.reduce((a, r) => a + Math.round(Number(r.debit) * 100), 0);
    const cr = rows.reduce((a, r) => a + Math.round(Number(r.credit) * 100), 0);
    expect(dr).toBe(cr);

    // payslip and annual report carry the vacation pay
    const ps = (await V.get(`/payroll/runs/${mar.id}/payslips/${empId}`).expect(200)).body;
    expect([ps.line.vacationDays, ps.line.averageDailyWage, ps.line.vacationPay]).toEqual(['5', '47619.05', '238095.25']);
    const annual = (await V.get('/payroll/reports/annual?year=2026').expect(200)).body;
    expect(annual.rows[0].gross).toBe('3010822.52');
    expect(annual.totals.gross).toBe('3010822.52');

    // April average excludes March vacationPay: wage Mar = 772727.27 over 17 days; cancelled Feb is ignored
    await V.post(`/payroll/runs/${feb.id}/cancel`).expect(200);
    const apr = (await V.get(avgUrl(4)).expect(200)).body;
    expect(apr.months.map((m: { month: number }) => m.month)).toEqual([3, 1]);
    expect(apr).toMatchObject({ totalWage: '1772727.27', totalDays: '39', dailyAverage: '45454.55', isFallback: false });
  });
});
