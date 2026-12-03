import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { accountIds, type Client, client, createCompany, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createPayrollTestApp, destroyPayrollTestApp } from './payroll-test-app';

describe('Payroll: parameters, settings, employees, annual report', () => {
  let ctx: LedgerTestContext;
  let companyId: string;
  let api: Client;
  let acc: (code: string) => string;
  let seq = 0;

  beforeAll(async () => {
    ctx = await createPayrollTestApp();
    companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1 });
    api = client(ctx, companyId);
    acc = await accountIds(api);
  });
  afterAll(() => destroyPayrollTestApp(ctx));

  const regno = () => `АБ${String(10000000 + ++seq)}`;
  const body = (over: Record<string, unknown> = {}) => ({
    code: `E-${++seq}`,
    lastName: 'Бат',
    firstName: 'Болд',
    registrationNumber: regno(),
    hireDate: '2026-01-01',
    baseSalary: '1500000.00',
    ...over,
  });
  const create = async (over: Record<string, unknown> = {}) => (await api.post('/payroll/employees', body(over)).expect(201)).body;

  it('parameters: seeded row, unverified, 404 before first effective date', async () => {
    const p = (await api.get('/payroll/parameters').expect(200)).body;
    expect(p.unverified).toBe(true);
    expect(p.pitBrackets.length).toBeGreaterThan(0);
    const d = (await api.get('/payroll/parameters?date=2025-06-30').expect(200)).body;
    expect(d.effectiveFrom <= '2025-06-30').toBe(true);
    await api.get('/payroll/parameters?date=2024-12-31').expect(404);
    await api.get('/payroll/parameters?date=bad').expect(400);
  });

  it('settings: defaults, PUT validation, roles', async () => {
    const s = (await api.get('/payroll/settings').expect(200)).body;
    expect(s.salaryExpenseAccount.code).toBe('7301');
    expect(s.deductionAccount.code).toBe('1701');
    expect(s.employerNdshRate).toBeNull();
    const ok = {
      salaryExpenseAccountId: acc('7301'),
      employerNdshExpenseAccountId: acc('7302'),
      salaryPayableAccountId: acc('3201'),
      ndshPayableAccountId: acc('3202'),
      pitPayableAccountId: acc('3303'),
      deductionAccountId: acc('1701'),
      employerNdshRate: '12.5',
    };
    const u = (await api.put('/payroll/settings', ok).expect(200)).body;
    expect(u.employerNdshRate).toBe('12.5');
    expect((await api.get('/payroll/settings').expect(200)).body.employerNdshRate).toBe('12.5');
    await api.put('/payroll/settings', { ...ok, salaryExpenseAccountId: acc('3201') }).expect(400);
    await api.put('/payroll/settings', { ...ok, deductionAccountId: acc('7301') }).expect(400);
    await api.put('/payroll/settings', { ...ok, salaryPayableAccountId: randomUUID() }).expect(400);
    await api.put('/payroll/settings', { ...ok, employerNdshRate: '1000' }).expect(400);
    await api.put('/payroll/settings', { ...ok, employerNdshRate: null }).expect(200);
    await client(ctx, companyId, 'accountant').put('/payroll/settings', ok).expect(403);
    await client(ctx, companyId, 'viewer').get('/payroll/settings').expect(200);
  });

  it('employees: CRUD, 409, validation, search, roles', async () => {
    const e = await create({ code: 'A-001', lastName: 'Дорж', firstName: 'Сараа', registrationNumber: 'УБ12345678' });
    expect(e.registrationNumber).toBe('УБ12345678');
    expect(e.isActive).toBe(true);
    expect(e.ndshInsured).toBe(true);
    expect((await api.get(`/payroll/employees/${e.id}`).expect(200)).body.code).toBe('A-001');

    const dupCode = await api.post('/payroll/employees', body({ code: 'A-001' })).expect(409);
    expect(dupCode.body.message).toContain('код');
    const dupReg = await api.post('/payroll/employees', body({ registrationNumber: 'УБ12345678' })).expect(409);
    expect(dupReg.body.message).toContain('регистр');

    await api.post('/payroll/employees', body({ registrationNumber: 'AB123' })).expect(400);
    await api.post('/payroll/employees', body({ baseSalary: '-5.00' })).expect(400);
    await api.post('/payroll/employees', body({ hireDate: '2026-05-01', terminationDate: '2026-04-01' })).expect(400);

    const up = (await api.put(`/payroll/employees/${e.id}`, body({ code: 'A-001', lastName: 'Дорж', registrationNumber: 'уб12345678', position: 'Нягтлан', isActive: false })).expect(200)).body;
    expect(up.position).toBe('Нягтлан');
    expect(up.registrationNumber).toBe('УБ12345678');
    await api.put(`/payroll/employees/${randomUUID()}`, body()).expect(404);
    const other = await create({ code: 'A-002' });
    await api.put(`/payroll/employees/${other.id}`, body({ code: 'A-001' })).expect(409);

    const found = (await api.get('/payroll/employees?search=%D0%B4%D0%BE%D1%80%D0%B6').expect(200)).body;
    expect(found.items.map((x: { code: string }) => x.code)).toEqual(['A-001']);
    expect((await api.get('/payroll/employees?search=%D0%A3%D0%911234').expect(200)).body.total).toBe(1);
    expect((await api.get('/payroll/employees?search=%25').expect(200)).body.total).toBe(0);
    const inactive = (await api.get('/payroll/employees?isActive=false').expect(200)).body;
    expect(inactive.items.map((x: { code: string }) => x.code)).toEqual(['A-001']);
    const paged = (await api.get('/payroll/employees?pageSize=1&page=2').expect(200)).body;
    expect(paged.items).toHaveLength(1);
    expect(paged.total).toBeGreaterThanOrEqual(2);

    await client(ctx, companyId, 'viewer').post('/payroll/employees', body()).expect(403);
    await client(ctx, companyId, 'viewer').get('/payroll/employees').expect(200);
    await client(ctx, companyId, 'accountant').post('/payroll/employees', body()).expect(201);
  });

  it('annual report: sums posted runs only', async () => {
    const e1 = await create({ code: 'R-001', lastName: 'Анар' });
    const e2 = await create({ code: 'R-002', lastName: 'Бүрнээ' });
    const e3 = await create({ code: 'R-003', lastName: 'Цэцэг' });
    const empty = (await api.get('/payroll/reports/annual?year=2031').expect(200)).body;
    expect(empty.rows).toEqual([]);
    expect(empty.totals.gross).toBe('0.00');

    const mk = async (month: number, status: string, lines: { e: { id: string; code: string; registrationNumber: string }; gross: string }[]) => {
      const runId = randomUUID();
      await ctx.db.withTenant(companyId, async (tx) => {
        await tx.execute(
          sql`insert into payroll.runs (id, company_id, year, month, status, scheduled_days, parameters, employer_ndsh_rate, created_by) values (${runId}, ${companyId}, 2031, ${month}, ${status}::payroll.run_status, 22, '{}'::jsonb, '12.5', ${ctx.userId})`,
        );
        for (const l of lines) {
          await tx.execute(
            sql`insert into payroll.run_lines (company_id, run_id, employee_id, employee_code, employee_name, registration_number, ndsh_insured, pit_credit_eligible, base_salary, worked_days, earned, gross, ndsh_base, employee_ndsh, employer_ndsh, pit_before_credit, pit_credit, pit, net)
                values (${companyId}, ${runId}, ${l.e.id}, ${l.e.code}, 'Тест', ${l.e.registrationNumber}, true, true, ${l.gross}, '22', ${l.gross}, ${l.gross}, ${l.gross}, '100.00', '125.50', '50.00', '10.00', '40.00', '800.25')`,
          );
        }
      });
    };
    await mk(1, 'posted', [{ e: e1, gross: '1000.00' }, { e: e2, gross: '2000.00' }]);
    await mk(2, 'posted', [{ e: e1, gross: '1000.50' }]);
    await mk(3, 'draft', [{ e: e3, gross: '9999.00' }]);
    await mk(4, 'cancelled', [{ e: e3, gross: '8888.00' }]);

    const r = (await api.get('/payroll/reports/annual?year=2031').expect(200)).body;
    expect(r.rows.map((x: { employeeCode: string }) => x.employeeCode)).toEqual(['R-001', 'R-002']);
    const a = r.rows[0];
    expect([a.months, a.gross, a.employeeNdsh, a.employerNdsh, a.pitBeforeCredit, a.pitCredit, a.pit, a.net]).toEqual([
      2, '2000.50', '200.00', '251.00', '100.00', '20.00', '80.00', '1600.50',
    ]);
    expect(r.rows[1].months).toBe(1);
    expect(r.totals).toEqual({
      gross: '4000.50', employeeNdsh: '300.00', employerNdsh: '376.50', pitBeforeCredit: '150.00', pitCredit: '30.00', pit: '120.00', net: '2400.75',
    });
    await api.get('/payroll/reports/annual?year=abc').expect(400);
  });
});
