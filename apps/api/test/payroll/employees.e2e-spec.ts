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
    expect(s.accidentRate).toBe('0.5');
    const ok = {
      salaryExpenseAccountId: acc('7301'),
      employerNdshExpenseAccountId: acc('7302'),
      salaryPayableAccountId: acc('3201'),
      ndshPayableAccountId: acc('3202'),
      pitPayableAccountId: acc('3303'),
      deductionAccountId: acc('1701'),
      accidentRate: '1.5',
    };
    const u = (await api.put('/payroll/settings', ok).expect(200)).body;
    expect(u.accidentRate).toBe('1.5');
    expect((await api.get('/payroll/settings').expect(200)).body.accidentRate).toBe('1.5');
    await api.put('/payroll/settings', { ...ok, salaryExpenseAccountId: acc('3201') }).expect(400);
    await api.put('/payroll/settings', { ...ok, deductionAccountId: acc('7301') }).expect(400);
    await api.put('/payroll/settings', { ...ok, salaryPayableAccountId: randomUUID() }).expect(400);
    await api.put('/payroll/settings', { ...ok, accidentRate: '3' }).expect(400);
    await api.put('/payroll/settings', { ...ok, accidentRate: '0.4' }).expect(400);
    await api.put('/payroll/settings', { ...ok, accidentRate: '0.5' }).expect(200);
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

  it('insured types: seeded, effective-dated list', async () => {
    const t = (await api.get('/payroll/insured-types?date=2026-01-31').expect(200)).body;
    const codes = t.map((x: { code: string }) => x.code);
    expect(codes).toEqual(expect.arrayContaining(['01001', '02001', '22001', '22011']));
    expect(new Set(codes).size).toBe(codes.length);
    const a = t.find((x: { code: string }) => x.code === '01001');
    expect(a.rates.pension).toEqual({ employer: '8.5', employee: '8.5' });
    expect(a.accident).toBe(true);
    expect((await api.get('/payroll/insured-types?date=2024-12-31').expect(200)).body).toEqual([]);
    await api.get('/payroll/insured-types?date=bad').expect(400);
    expect((await api.get('/payroll/insured-types').expect(200)).body.length).toBe(codes.length);
  });

  it('org units: CRUD, kind filter, 409, kind immutable, roles', async () => {
    const b = (await api.post('/payroll/org-units', { kind: 'branch', name: 'Төв салбар' }).expect(201)).body;
    expect(b).toMatchObject({ kind: 'branch', name: 'Төв салбар', isActive: true });
    await api.post('/payroll/org-units', { kind: 'branch', name: 'Төв салбар' }).expect(409);
    const d = (await api.post('/payroll/org-units', { kind: 'department', name: 'Төв салбар' }).expect(201)).body;
    await api.post('/payroll/org-units', { kind: 'department', name: '' }).expect(400);
    const upd = (await api.put(`/payroll/org-units/${b.id}`, { kind: 'branch', name: 'Төв', isActive: false }).expect(200)).body;
    expect(upd).toMatchObject({ name: 'Төв', isActive: false });
    await api.put(`/payroll/org-units/${b.id}`, { kind: 'department', name: 'Төв' }).expect(400);
    await api.put(`/payroll/org-units/${d.id}`, { kind: 'department', name: 'Төв', isActive: true }).expect(200);
    await api.put(`/payroll/org-units/${randomUUID()}`, { kind: 'branch', name: 'x' }).expect(404);
    const c = await api.post('/payroll/org-units', { kind: 'branch', name: 'Баруун' }).expect(201);
    await api.put(`/payroll/org-units/${c.body.id}`, { kind: 'branch', name: 'Төв' }).expect(409);
    const act = (await api.get('/payroll/org-units').expect(200)).body.map((x: { name: string }) => x.name);
    expect(act).toEqual(expect.not.arrayContaining(['Төв салбар']));
    expect((await api.get('/payroll/org-units?kind=branch').expect(200)).body.map((x: { id: string }) => x.id)).toEqual([c.body.id]);
    expect((await api.get('/payroll/org-units?kind=branch&includeInactive=true').expect(200)).body).toHaveLength(2);
    await api.get('/payroll/org-units?kind=zzz').expect(400);
    await client(ctx, companyId, 'viewer').post('/payroll/org-units', { kind: 'branch', name: 'Y' }).expect(403);
    await client(ctx, companyId, 'viewer').get('/payroll/org-units').expect(200);
  });

  it('employees: insured type, org units, accident rate validation', async () => {
    const br = (await api.post('/payroll/org-units', { kind: 'branch', name: 'Ажилтны салбар' }).expect(201)).body;
    const dp = (await api.post('/payroll/org-units', { kind: 'department', name: 'Нягтлан бодох' }).expect(201)).body;
    const off = (await api.post('/payroll/org-units', { kind: 'department', name: 'Хаасан', isActive: false }).expect(201)).body;
    const e = await create({ branchId: br.id, departmentId: dp.id, insuredTypeCode: '22011', accidentRate: '2.5', residency: 'non_resident', taxpayerNumber: '1234567' });
    expect(e.branch).toEqual({ id: br.id, name: 'Ажилтны салбар' });
    expect(e.department).toEqual({ id: dp.id, name: 'Нягтлан бодох' });
    expect(e).toMatchObject({ insuredTypeCode: '22011', accidentRate: '2.5', residency: 'non_resident', taxpayerNumber: '1234567' });
    expect(e.insuredTypeName).toContain('');
    expect(typeof e.insuredTypeName).toBe('string');
    const d = await create({});
    expect(d).toMatchObject({ insuredTypeCode: '01001', accidentRate: null, residency: 'resident', branch: null, department: null });
    const bad = (over: Record<string, unknown>) => api.post('/payroll/employees', body(over)).expect(400);
    await bad({ insuredTypeCode: '99999' });
    await bad({ branchId: dp.id });
    await bad({ departmentId: br.id });
    await bad({ departmentId: off.id });
    await bad({ branchId: randomUUID() });
    await bad({ accidentRate: '3' });
    await api.put(`/payroll/employees/${e.id}`, body({ code: e.code, registrationNumber: e.registrationNumber, insuredTypeCode: '12345' })).expect(400);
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
          sql`insert into payroll.runs (id, company_id, year, month, status, scheduled_days, parameters, created_by) values (${runId}, ${companyId}, 2031, ${month}, ${status}::payroll.run_status, 22, '{}'::jsonb, ${ctx.userId})`,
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
