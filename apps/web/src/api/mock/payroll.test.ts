import Decimal from 'decimal.js';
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
    const edited = await api.updatePayrollLine(run.id, line.id, { workedDays: '21', vacationDays: '0', overtime: '0.00', bonus: '300000.00', otherAdditions: '0.00', otherDeductions: '100000.00', note: null });
    const l2 = edited.lines.find((l) => l.id === line.id)!;
    expect(l2.gross).toBe('1500000.00');
    expect(l2.employeeNdsh).toBe('172500.00');
    expect(l2.net).toBe(new Decimalish(l2).net);
    await expectApiError(api.updatePayrollLine(run.id, line.id, { workedDays: '21', vacationDays: '0', overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', otherDeductions: '99999999.00', note: null }), 400);

    const posted = await api.postPayrollRun(run.id);
    expect(posted.status).toBe('posted');
    const entry = await api.getJournalEntry(posted.journalEntryId!);
    expect(entry.source).toBe('payroll');
    expect(entry.date).toBe('2026-11-30');
    const dr = entry.lines.reduce((s, l) => s + Number(l.debit), 0);
    const cr = entry.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(dr).toBeCloseTo(cr, 2);
    expect(dr).toBeCloseTo(Number(posted.totals.gross) + Number(posted.totals.employerNdsh), 2);

    await expectApiError(api.updatePayrollLine(run.id, line.id, { workedDays: '21', vacationDays: '0', overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', otherDeductions: '0.00', note: null }), 409);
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

  it('salary advances: journal to advance account, draft run line read-only advance, cancel, errors', async () => {
    const s = await api.getPayrollSettings();
    expect(s.advanceAccount).not.toBeNull();
    const cash = (await api.listCashBankAccounts()).find((a) => a.kind === 'bank' && a.isActive)!;
    const emp = (await api.listEmployees({})).items.find((e) => e.baseSalary === '1200000.00')!;
    const run = await api.createPayrollRun({ year: 2026, month: 11 });
    const base = run.lines.find((l) => l.employeeId === emp.id)!;
    expect(base.advance).toBe('0.00');

    await expectApiError(api.createPayrollAdvance({ date: '2026-12-01', year: 2026, month: 11, cashBankAccountId: cash.id, description: null, lines: [{ employeeId: emp.id, amount: '1.00' }] }), 400);
    const adv = await api.createPayrollAdvance({ date: '2026-11-15', year: 2026, month: 11, cashBankAccountId: cash.id, description: null, lines: [{ employeeId: emp.id, amount: '480000.00' }] });
    expect(adv.status).toBe('posted');
    expect(adv.total).toBe('480000.00');
    const entry = await api.getJournalEntry(adv.journalEntryId!);
    expect(entry.lines.find((l) => l.accountId === s.advanceAccount!.id)?.debit).toBe('480000.00');
    expect(entry.lines.find((l) => l.accountId === cash.accountId)?.credit).toBe('480000.00');

    const after = (await api.getPayrollRun(run.id)).lines.find((l) => l.employeeId === emp.id)!;
    expect(after.advance).toBe('480000.00');
    expect(Number(after.net)).toBeCloseTo(Number(base.net) - 480000, 2);
    expect((await api.listPayrollAdvances({ year: 2026, month: 11 })).map((x) => x.id)).toContain(adv.id);

    await api.cancelPayrollAdvance(adv.id, {});
    expect((await api.getPayrollAdvance(adv.id)).status).toBe('cancelled');
    expect((await api.getPayrollRun(run.id)).lines.find((l) => l.employeeId === emp.id)!.advance).toBe('0.00');
    await expectApiError(api.cancelPayrollAdvance(adv.id, {}), 409);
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
      advanceAccountId: s.advanceAccount!.id,
      accidentRate: '1',
    });
    const run = await api.createPayrollRun({ year: 2026, month: 12, scheduledDays: 22 });
    const l = run.lines.find((x) => x.baseSalary === '1200000.00')!;
    expect(l.accidentRate).toBe('1');
    expect(l.employerNdsh).toBe('156000.00');
    await api.deletePayrollRun(run.id);
    await expectApiError(api.getPayrollRun(run.id), 404);
  });
  it('vacation pay: fallback average, posted history average, limit check', async () => {
    const dec = (v: Decimal.Value) => new Decimal(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
    const input = (workedDays: string, vacationDays: string) => ({ workedDays, vacationDays, overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', otherDeductions: '0.00', note: null });
    const run = await api.createPayrollRun({ year: 2026, month: 11 });
    const line = run.lines.find((l) => l.baseSalary === '1200000.00')!;
    const emp = line.employeeId;

    const fb = await api.getAverageWage(emp, 2026, 9);
    expect(fb.isFallback).toBe(true);
    expect(fb.months).toHaveLength(0);
    expect(fb.dailyAverage).toBe(dec(new Decimal(1200000).div(22)));

    const hist = await api.getAverageWage(emp, 2026, 11);
    expect(hist.isFallback).toBe(false);
    expect(hist.months).toHaveLength(1);
    expect(hist.months[0]).toMatchObject({ year: 2026, month: 10, wage: '1200000.00' });
    expect(hist.dailyAverage).toBe(dec(new Decimal(1200000).div(hist.totalDays)));

    await expectApiError(api.updatePayrollLine(run.id, line.id, input(String(run.scheduledDays), '1')), 400);
    const wd = run.scheduledDays - 3;
    const edited = await api.updatePayrollLine(run.id, line.id, input(String(wd), '3'));
    const l = edited.lines.find((x) => x.id === line.id)!;
    expect(l.averageDailyWage).toBe(hist.dailyAverage);
    expect(l.vacationPay).toBe(dec(new Decimal(hist.dailyAverage).times(3)));
    expect(new Decimal(l.gross).minus(l.earned).toFixed(2)).toBe(l.vacationPay);
    await api.postPayrollRun(run.id);

    const next = await api.getAverageWage(emp, 2026, 12);
    expect(next.months.map((m) => m.month)).toEqual([11, 10]);
    expect(next.months[0]).toMatchObject({ wage: l.earned, workedDays: String(wd) });
    expect(next.totalWage).toBe(new Decimal(l.earned).plus('1200000.00').toFixed(2));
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
