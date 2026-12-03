import { describe, expect, it } from 'vitest';
import { calcLine, creditFor, defaultWorkedDays, parametersFor, progressivePit, weekdaysInMonth } from './payroll-logic';

const P = parametersFor('2026-12-31');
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
    const r = calcLine(P, '12.5', { ...base, baseSalary: '1000000' });
    expect(r).toMatchObject({ gross: '1000000.00', ndshBase: '1000000.00', employeeNdsh: '115000.00', employerNdsh: '125000.00', pitBeforeCredit: '88500.00', pitCredit: '18000.00', pit: '70500.00', net: '814500.00' });
  });
  it('prorates earned', () => {
    expect(calcLine(P, '12.5', { ...base, baseSalary: '1000000', workedDays: 11 }).earned).toBe('500000.00');
  });
  it('applies NDSh ceiling (792000 x 10)', () => {
    const r = calcLine(P, '12.5', { ...base, baseSalary: '10000000' });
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
    const small = calcLine(P, '12.5', { ...base, baseSalary: '100000' });
    expect([small.pitBeforeCredit, small.pitCredit, small.pit]).toEqual(['8850.00', '8850.00', '0.00']);
  });
  it('respects non-insured and ineligible flags; deductions reduce net', () => {
    const r = calcLine(P, '12.5', { ...base, baseSalary: '1000000', ndshInsured: false, pitCreditEligible: false, advance: 100000, otherDeductions: 5000 });
    expect([r.employeeNdsh, r.employerNdsh, r.pitBeforeCredit, r.pitCredit, r.net]).toEqual(['0.00', '0.00', '100000.00', '0.00', '795000.00']);
  });
  it('rounds half up and honours employer rate override', () => {
    const r = calcLine(P, '1', { ...base, baseSalary: '1000000', workedDays: 1, scheduledDays: 3 });
    expect(r.earned).toBe('333333.33');
    expect(r.employerNdsh).toBe('3333.33');
  });
});
