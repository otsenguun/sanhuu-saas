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
    const input = { ...e, registrationNumber: 'АБ12345678', code: 'Н-1' };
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

  it('delete draft and employer rate override', async () => {
    const s = await api.getPayrollSettings();
    await api.updatePayrollSettings({
      salaryExpenseAccountId: s.salaryExpenseAccount!.id,
      employerNdshExpenseAccountId: s.employerNdshExpenseAccount!.id,
      salaryPayableAccountId: s.salaryPayableAccount!.id,
      ndshPayableAccountId: s.ndshPayableAccount!.id,
      pitPayableAccountId: s.pitPayableAccount!.id,
      deductionAccountId: s.deductionAccount!.id,
      employerNdshRate: '10',
    });
    const run = await api.createPayrollRun({ year: 2026, month: 12, scheduledDays: 22 });
    expect(run.employerNdshRate).toBe('10');
    const l = run.lines.find((x) => x.baseSalary === '1200000.00')!;
    expect(l.employerNdsh).toBe('120000.00');
    await api.deletePayrollRun(run.id);
    await expectApiError(api.getPayrollRun(run.id), 404);
  });
});

/** net = gross − employeeNdsh − pit − advance − otherDeductions (мөрийн утгаас) */
class Decimalish {
  net: string;
  constructor(l: { gross: string; employeeNdsh: string; pit: string; advance: string; otherDeductions: string }) {
    this.net = (Number(l.gross) - Number(l.employeeNdsh) - Number(l.pit) - Number(l.advance) - Number(l.otherDeductions)).toFixed(2);
  }
}
