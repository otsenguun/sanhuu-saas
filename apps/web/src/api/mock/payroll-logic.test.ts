import { describe, expect, it } from 'vitest';
import { calcLine, creditFor, defaultWorkedDays, insuredTypesFor, parametersFor, progressivePit, weekdaysInMonth } from './payroll-logic';

const P = parametersFor('2026-12-31');
const T = (code: string) => insuredTypesFor('2026-12-31').find((t) => t.code === code)!;
const T01 = T('01001');
const base = { scheduledDays: 22, workedDays: 22, overtime: 0, bonus: 0, otherAdditions: 0, advance: 0, otherDeductions: 0, ndshInsured: true, pitCreditEligible: true };

describe('payroll weekdays', () => {
  it('counts Mon-Fri', () => {
    expect(weekdaysInMonth(2026, 12)).toBe(23);
    expect(weekdaysInMonth(2026, 2)).toBe(20);
  });
  it('prorates hire/termination month by weekdays, capped at scheduled', () => {
    expect(defaultWorkedDays(2026, 12, 23, '2026-01-01', null)).toBe(23);
    expect(defaultWorkedDays(2026, 12, 23, '2026-12-15', null)).toBe(13);
    expect(defaultWorkedDays(2026, 12, 23, '2026-01-01', '2026-12-10')).toBe(8);
    expect(defaultWorkedDays(2026, 12, 10, '2026-12-01', null)).toBe(10);
  });
});

describe('payroll calc', () => {
  it('standard salary 1,000,000 (credit 18,000)', () => {
    const r = calcLine(P, T01, '0.5', { ...base, baseSalary: '1000000' });
    expect(r).toMatchObject({ gross: '1000000.00', ndshBase: '1000000.00', employeeNdsh: '115000.00', employerNdsh: '125000.00', pitBeforeCredit: '88500.00', pitCredit: '18000.00', pit: '70500.00', net: '814500.00' });
  });
  it('prorates earned', () => {
    expect(calcLine(P, T01, '0.5', { ...base, baseSalary: '1000000', workedDays: 11 }).earned).toBe('500000.00');
  });
  it('applies NDSh ceiling (792000 x 10)', () => {
    const r = calcLine(P, T01, '0.5', { ...base, baseSalary: '10000000' });
    expect(r.ndshBase).toBe('7920000.00');
    expect(r.employeeNdsh).toBe('910800.00');
    expect(r.employerNdsh).toBe('990000.00');
    expect(r.pitCredit).toBe('0.00');
  });
  it('progressive PIT across brackets', () => {
    expect(progressivePit('10000000', P.pitBrackets).toFixed(2)).toBe('1000000.00');
    expect(progressivePit('12000000', P.pitBrackets).toFixed(2)).toBe('1300000.00');
    expect(progressivePit('20000000', P.pitBrackets).toFixed(2)).toBe('2750000.00');
  });
  it('credit by gross bracket and capped by PIT', () => {
    expect(creditFor('500000', P.pitCredits).toFixed(2)).toBe('20000.00');
    expect(creditFor('500000.01', P.pitCredits).toFixed(2)).toBe('18000.00');
    const small = calcLine(P, T01, '0.5', { ...base, baseSalary: '100000' });
    expect([small.pitBeforeCredit, small.pitCredit, small.pit]).toEqual(['8850.00', '8850.00', '0.00']);
  });
  it('respects non-insured and ineligible flags; deductions reduce net', () => {
    const r = calcLine(P, T01, '0.5', { ...base, baseSalary: '1000000', ndshInsured: false, pitCreditEligible: false, advance: 100000, otherDeductions: 5000 });
    expect([r.employeeNdsh, r.employerNdsh, r.pitBeforeCredit, r.pitCredit, r.net]).toEqual(['0.00', '0.00', '100000.00', '0.00', '795000.00']);
  });
  it('rounds half up and honours accident rate', () => {
    const r = calcLine(P, T01, '1', { ...base, baseSalary: '1000000', workedDays: 1, scheduledDays: 3 });
    expect(r.earned).toBe('333333.33');
    expect(r.ndshBreakdown.accident).toBe('3333.33');
    expect(r.accidentRate).toBe('1');
  });
});

describe('NDSh by insured type', () => {
  const at = (code: string, accident = '0.5') => calcLine(P, T(code), accident, { ...base, baseSalary: '1500000' });
  it('01001 at 1,500,000 with accident 0.5', () => {
    const r = at('01001');
    expect([r.employeeNdsh, r.employerNdsh, r.ndshBreakdown.accident, r.ndshBreakdown.pension.employee]).toEqual(['172500.00', '187500.00', '7500.00', '127500.00']);
    expect(r.insuredTypeCode).toBe('01001');
  });
  it('22011 working pensioner: only benefit (employee 0.8, employer 1.0) + accident', () => {
    const r = at('22011');
    expect([r.employeeNdsh, r.employerNdsh]).toEqual(['12000.00', '22500.00']);
    expect(r.ndshBreakdown.pension).toEqual({ employer: '0.00', employee: '0.00' });
  });
  it('02001 has no unemployment and no accident', () => {
    const r = at('02001');
    expect(r.ndshBreakdown.unemployment).toEqual({ employer: '0.00', employee: '0.00' });
    expect(r.ndshBreakdown.accident).toBe('0.00');
    expect([r.employeeNdsh, r.employerNdsh]).toEqual(['169500.00', '172500.00']);
  });
});
