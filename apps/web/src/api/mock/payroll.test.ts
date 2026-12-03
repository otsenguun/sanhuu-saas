import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

const expectApiError = async (p: Promise<unknown>, status: number) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiRequestError);
  expect((err as ApiRequestError).status).toBe(status);
};

describe('mock payroll API', () => {
  let api: ApiClient;

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
  });

  it('seeds employees and unverified parameters; rejects duplicate code / regno', async () => {
    const list = await api.listEmployees({});
    expect(list.total).toBeGreaterThanOrEqual(4);
    expect((await api.getPayrollParameters()).unverified).toBe(true);
    const e = list.items[0];
    const input = { ...e, branchId: e.branch?.id ?? null, departmentId: e.department?.id ?? null, registrationNumber: 'АБ12345678', code: 'Н-1' };
    await expectApiError(api.createEmployee({ ...input, code: e.code }), 409);
    await expectApiError(api.createEmployee({ ...input, registrationNumber: e.registrationNumber }), 409);
    await expectApiError(api.createEmployee({ ...input, registrationNumber: 'bad' }), 400);
  });

  it('runs lifecycle: create (409 on duplicate), edit line, post journal, cancel', async () => {
    const run = await api.createPayrollRun({ year: 2026, month: 11 });
    expect(run.status).toBe('draft');
    expect(run.scheduledDays).toBe(21);
    await expectApiError(api.createPayrollRun({ year: 2026, month: 11 }), 409);

    const line = run.lines.find((l) => l.baseSalary === '1200000.00')!;
    expect(line.gross).toBe('1200000.00');
    const edited = await api.updatePayrollLine(run.id, line.id, { workedDays: '21', overtime: '0.00', bonus: '300000.00', otherAdditions: '0.00', advance: '100000.00', otherDeductions: '0.00', note: null });
    const l2 = edited.lines.find((l) => l.id === line.id)!;
    expect(l2.gross).toBe('1500000.00');
    expect(l2.employeeNdsh).toBe('172500.00');
    expect(l2.net).toBe(new Decimalish(l2).net);
    await expectApiError(api.updatePayrollLine(run.id, line.id, { workedDays: '21', overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', advance: '99999999.00', otherDeductions: '0.00', note: null }), 400);

    const posted = await api.postPayrollRun(run.id);
    expect(posted.status).toBe('posted');
    const entry = await api.getJournalEntry(posted.journalEntryId!);
    expect(entry.source).toBe('payroll');
    expect(entry.date).toBe('2026-11-30');
    const dr = entry.lines.reduce((s, l) => s + Number(l.debit), 0);
    const cr = entry.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(dr).toBeCloseTo(cr, 2);
    expect(dr).toBeCloseTo(Number(posted.totals.gross) + Number(posted.totals.employerNdsh), 2);

    await expectApiError(api.updatePayrollLine(run.id, line.id, { workedDays: '21', overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', advance: '0.00', otherDeductions: '0.00', note: null }), 409);
    await expectApiError(api.deletePayrollRun(run.id), 409);
    await expectApiError(api.postPayrollRun(run.id), 409);

    const annual = await api.getAnnualPayrollReport(2026);
    expect(annual.rows.length).toBeGreaterThan(0);
    expect((await api.getPayslip(run.id, line.employeeId)).line.id).toBe(line.id);

    const cancelled = await api.cancelPayrollRun(run.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.reversalEntryId).toBeTruthy();
    await expectApiError(api.cancelPayrollRun(run.id), 409);
    // Цуцлагдсан сард дахин тооцоо үүсгэж болно
    expect((await api.createPayrollRun({ year: 2026, month: 11 })).status).toBe('draft');
  });

  it('delete draft and accident rate default', async () => {
    const s = await api.getPayrollSettings();
    await api.updatePayrollSettings({
      salaryExpenseAccountId: s.salaryExpenseAccount!.id,
      employerNdshExpenseAccountId: s.employerNdshExpenseAccount!.id,
      salaryPayableAccountId: s.salaryPayableAccount!.id,
      ndshPayableAccountId: s.ndshPayableAccount!.id,
      pitPayableAccountId: s.pitPayableAccount!.id,
      deductionAccountId: s.deductionAccount!.id,
      accidentRate: '1',
    });
    const run = await api.createPayrollRun({ year: 2026, month: 12, scheduledDays: 22 });
    const l = run.lines.find((x) => x.baseSalary === '1200000.00')!;
    expect(l.accidentRate).toBe('1');
    expect(l.employerNdsh).toBe('156000.00');
    await api.deletePayrollRun(run.id);
    await expectApiError(api.getPayrollRun(run.id), 404);
  });
});

describe('mock payroll insured types and org units', () => {
  it('uses the insured type per employee (working pensioner 22011) and snapshots types in the run', async () => {
    tokenStore.set(null);
    companyStore.set(null);
    const api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
    const types = await api.listInsuredTypes();
    expect(types.map((t) => t.code)).toContain('22011');
    const run = await api.createPayrollRun({ year: 2026, month: 12, scheduledDays: 22 });
    expect(run.insuredTypes.length).toBe(types.length);
    const l = run.lines.find((x) => x.insuredTypeCode === '22011')!;
    expect(l.baseSalary).toBe('1500000.00');
    expect([l.employeeNdsh, l.employerNdsh]).toEqual(['12000.00', '22500.00']);
    const e = (await api.listEmployees({ search: 'Цэрэн' })).items[0];
    expect(e.insuredTypeName).toContain('тэтгэвэр');
    expect(e.department?.name).toBe('Захиргаа');
  });

  it('manages org units and rejects bad refs', async () => {
    tokenStore.set(null);
    companyStore.set(null);
    const api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
    const u = await api.createOrgUnit({ kind: 'department', name: 'Хууль эрх зүй', isActive: true });
    await expectApiError(api.createOrgUnit({ kind: 'department', name: 'хууль эрх зүй', isActive: true }), 409);
    await api.updateOrgUnit(u.id, { kind: 'department', name: 'Хууль', isActive: false });
    expect((await api.listOrgUnits({ kind: 'department' })).some((x) => x.id === u.id)).toBe(false);
    expect((await api.listOrgUnits({ kind: 'department', includeInactive: true })).find((x) => x.id === u.id)?.name).toBe('Хууль');
    const e = (await api.listEmployees({})).items[0];
    const input = { ...e, branchId: null, departmentId: null, code: 'Н-77', registrationNumber: 'АБ12345678' };
    await expectApiError(api.createEmployee({ ...input, insuredTypeCode: '99999' }), 400);
    await expectApiError(api.createEmployee({ ...input, branchId: u.id }), 400);
  });
});

/** net = gross − employeeNdsh − pit − advance − otherDeductions (мөрийн утгаас) */
class Decimalish {
  net: string;
  constructor(l: { gross: string; employeeNdsh: string; pit: string; advance: string; otherDeductions: string }) {
    this.net = (Number(l.gross) - Number(l.employeeNdsh) - Number(l.pit) - Number(l.advance) - Number(l.otherDeductions)).toFixed(2);
  }
}
