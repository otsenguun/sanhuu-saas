import type { InsuredType } from '@sanhuu/shared';
import { INSURED_TYPE_SEEDS, INSURED_TYPES_EFFECTIVE_FROM } from '../parameters/insured-types.seed';
import { STATUTORY_PARAMETER_SEEDS } from '../parameters/parameters.seed';
import {
  calcAverageWage,
  calcLine,
  daysWithinSchedule,
  calcNdsh,
  creditForGross,
  defaultWorkedDays,
  isEligibleInMonth,
  progressivePit,
  sumTotals,
  weekdaysBetween,
  weekdaysInMonth,
} from './payroll-calc';

const P = STATUTORY_PARAMETER_SEEDS[0];
const T = (code: string): InsuredType => {
  const x = INSURED_TYPE_SEEDS.find((s) => s.code === code)!;
  const pair = (v: [string, string]) => ({ employer: v[0], employee: v[1] });
  return {
    code,
    name: x.name,
    base: x.base,
    rates: { pension: pair(x.pension), benefit: pair(x.benefit), unemployment: pair(x.unemployment), health: pair(x.health) },
    accident: x.accident,
    effectiveFrom: INSURED_TYPES_EFFECTIVE_FROM,
  };
};
const T01001 = T('01001');
const base = {
  baseSalary: '1000000.00',
  workedDays: '22',
  scheduledDays: 22,
  overtime: '0.00',
  bonus: '0.00',
  otherAdditions: '0.00',
  vacationDays: '0',
  averageDailyWage: '0.00',
  advance: '0.00',
  otherDeductions: '0.00',
  ndshInsured: true,
  pitCreditEligible: true,
};

describe('payroll-calc', () => {
  it('weekdays', () => {
    expect(weekdaysInMonth(2026, 1)).toBe(22);
    expect(weekdaysInMonth(2026, 2)).toBe(20);
    expect(weekdaysBetween('2026-01-03', '2026-01-04')).toBe(0);
    expect(weekdaysBetween('2026-01-05', '2026-01-05')).toBe(1);
    expect(weekdaysBetween('2026-01-10', '2026-01-01')).toBe(0);
  });

  it('proration', () => {
    expect(defaultWorkedDays(2026, 1, 22, '2020-01-01', null)).toBe('22');
    expect(defaultWorkedDays(2026, 1, 22, '2026-01-15', null)).toBe('12'); // 15,16,19-23,26-30
    expect(defaultWorkedDays(2026, 1, 22, '2020-01-01', '2026-01-09')).toBe('7'); // 1,2,5-9
    expect(defaultWorkedDays(2026, 1, 22, '2026-01-12', '2026-01-16')).toBe('5');
    expect(defaultWorkedDays(2026, 1, 20, '2026-01-15', null)).toBe('10.91'); // 20x12/22
  });

  it('eligibility', () => {
    const e = { hireDate: '2026-02-01', terminationDate: null, isActive: true };
    expect(isEligibleInMonth(e, 2026, 1)).toBe(false);
    expect(isEligibleInMonth(e, 2026, 2)).toBe(true);
    expect(isEligibleInMonth({ ...e, hireDate: '2020-01-01', terminationDate: '2026-01-31' }, 2026, 2)).toBe(false);
    expect(isEligibleInMonth({ ...e, hireDate: '2020-01-01', terminationDate: '2026-02-01' }, 2026, 2)).toBe(true);
    expect(isEligibleInMonth({ ...e, isActive: false }, 2026, 2)).toBe(false);
  });

  it('progressive PIT crosses brackets', () => {
    expect(progressivePit('1000000', P.pitBrackets).toFixed(2)).toBe('100000.00');
    expect(progressivePit('10000000', P.pitBrackets).toFixed(2)).toBe('1000000.00');
    expect(progressivePit('12000000', P.pitBrackets).toFixed(2)).toBe('1300000.00');
    expect(progressivePit('15000000', P.pitBrackets).toFixed(2)).toBe('1750000.00');
    expect(progressivePit('17000000', P.pitBrackets).toFixed(2)).toBe('2150000.00');
    expect(progressivePit('0', P.pitBrackets).toFixed(2)).toBe('0.00');
    expect(progressivePit('0.05', P.pitBrackets).toFixed(2)).toBe('0.01');
  });

  it('credit brackets (upTo inclusive, null = no limit)', () => {
    expect(creditForGross('500000', P.pitCredits).toFixed(2)).toBe('20000.00');
    expect(creditForGross('500000.01', P.pitCredits).toFixed(2)).toBe('18000.00');
    expect(creditForGross('3000000', P.pitCredits).toFixed(2)).toBe('10000.00');
    expect(creditForGross('3000000.01', P.pitCredits).toFixed(2)).toBe('0.00');
  });

  it('full line, standard', () => {
    expect(calcLine(base, P, T01001, '0.5')).toEqual({
      earned: '1000000.00',
      averageDailyWage: '0.00',
      vacationPay: '0.00',
      gross: '1000000.00',
      ndshBase: '1000000.00',
      employeeNdsh: '115000.00',
      employerNdsh: '125000.00',
      ndshBreakdown: {
        pension: { employer: '85000.00', employee: '85000.00' },
        benefit: { employer: '10000.00', employee: '8000.00' },
        unemployment: { employer: '5000.00', employee: '2000.00' },
        health: { employer: '20000.00', employee: '20000.00' },
        accident: '5000.00',
      },
      pitBeforeCredit: '88500.00',
      pitCredit: '18000.00',
      pit: '70500.00',
      net: '814500.00',
    });
  });

  it('credit capped at pitBeforeCredit; not eligible', () => {
    const small = calcLine({ ...base, baseSalary: '100000.00' }, P, T01001, '0.5');
    expect(small.pitBeforeCredit).toBe('8850.00');
    expect(small.pitCredit).toBe('8850.00');
    expect(small.pit).toBe('0.00');
    const no = calcLine({ ...base, pitCreditEligible: false }, P, T01001, '0.5');
    expect(no.pitCredit).toBe('0.00');
    expect(no.pit).toBe('88500.00');
  });

  it('NDSh ceiling and uninsured', () => {
    const hi = calcLine({ ...base, baseSalary: '12000000.00' }, P, T01001, '0.5');
    expect(hi.ndshBase).toBe('7920000.00');
    expect(hi.employeeNdsh).toBe('910800.00');
    expect(hi.employerNdsh).toBe('990000.00');
    const un = calcLine({ ...base, ndshInsured: false }, P, T01001, '0.5');
    expect([un.ndshBase, un.employeeNdsh, un.employerNdsh]).toEqual(['0.00', '0.00', '0.00']);
    expect(un.pitBeforeCredit).toBe('100000.00');
  });

  it('rounding half up per component', () => {
    const x = calcLine({ ...base, baseSalary: '100.00', workedDays: '1', scheduledDays: 3 }, P, T01001, '0.5');
    expect(x.earned).toBe('33.33');
    expect(x.employeeNdsh).toBe('3.84'); // 2.83+0.27+0.07+0.67 (бүрэлдэхүүн тус бүр round2)
    expect(x.employerNdsh).toBe('4.17'); // 4.16625
    const y = calcLine({ ...base, baseSalary: '1000001.00', workedDays: '13', overtime: '100.00', bonus: '50.50' }, P, T01001, '0.5');
    expect(y.earned).toBe('590909.68'); // 590909.6818
    expect(y.gross).toBe('591060.18');
    expect(y.employeeNdsh).toBe('67971.92'); // 67971.9207
  });

  it('negative net is reported', () => {
    expect(Number(calcLine({ ...base, advance: '2000000.00' }, P, T01001, '0.5').net)).toBeLessThan(0);
  });

  it('totals', () => {
    const a = calcLine(base, P, T01001, '0.5');
    const t = sumTotals([
      { ...a, advance: '0.00', otherDeductions: '0.00' },
      { ...a, advance: '5.00', otherDeductions: '0.00' },
    ]);
    expect(t.gross).toBe('2000000.00');
    expect(t.advance).toBe('5.00');
    expect(t.pit).toBe((2 * Number(a.pit)).toFixed(2));
  });
  describe('НДШ по даатгуулагчийн төрлийн код', () => {
    const sumOf = (b: ReturnType<typeof calcNdsh>['breakdown'], k: 'employer' | 'employee') =>
      (['pension', 'benefit', 'unemployment', 'health'] as const).reduce((a, c) => a + Number(b[c][k]), 0);

    it('01001 @ 1,500,000, accident 0.5', () => {
      const r = calcNdsh('1500000', T('01001'), '0.5');
      expect(r.breakdown).toEqual({
        pension: { employer: '127500.00', employee: '127500.00' },
        benefit: { employer: '15000.00', employee: '12000.00' },
        unemployment: { employer: '7500.00', employee: '3000.00' },
        health: { employer: '30000.00', employee: '30000.00' },
        accident: '7500.00',
      });
      expect(r.employee.toFixed(2)).toBe('172500.00');
      expect(r.employer.toFixed(2)).toBe('187500.00');
    });

    it('22011 pensioner: only benefit employer + employee benefit', () => {
      const r = calcNdsh('1500000', T('22011'), '0.5');
      expect(r.employee.toFixed(2)).toBe('12000.00');
      expect(r.employer.toFixed(2)).toBe('22500.00');
      expect(r.breakdown.benefit.employer).toBe('15000.00');
      expect(r.breakdown.accident).toBe('7500.00');
      expect(r.breakdown.unemployment).toEqual({ employer: '0.00', employee: '0.00' });
      expect(r.breakdown.health).toEqual({ employer: '0.00', employee: '0.00' });
    });

    it('22001: no unemployment/health', () => {
      const r = calcNdsh('1000000', T('22001'), '0.5');
      expect(r.breakdown.unemployment).toEqual({ employer: '0.00', employee: '0.00' });
      expect(r.breakdown.health).toEqual({ employer: '0.00', employee: '0.00' });
      expect(Number(r.breakdown.pension.employee)).toBeGreaterThan(0);
    });

    it('02001: no unemployment and no accident', () => {
      const r = calcNdsh('1000000', T('02001'), '2.5');
      expect(r.breakdown.unemployment).toEqual({ employer: '0.00', employee: '0.00' });
      expect(r.breakdown.accident).toBe('0.00');
    });

    it('accident rate override 2.5', () => {
      const r = calcNdsh('1500000', T('01001'), '2.5');
      expect(r.breakdown.accident).toBe('37500.00');
      expect(r.employer.toFixed(2)).toBe('217500.00');
    });

    it('ceiling applied per component; breakdown sums equal totals', () => {
      const l = calcLine({ ...base, baseSalary: '12000000.00' }, P, T('01001'), '0.5');
      expect(l.ndshBase).toBe('7920000.00');
      expect(l.ndshBreakdown.pension.employee).toBe('673200.00');
      expect(l.ndshBreakdown.health.employer).toBe('158400.00');
      expect(sumOf(l.ndshBreakdown, 'employee').toFixed(2)).toBe(l.employeeNdsh);
      expect((sumOf(l.ndshBreakdown, 'employer') + Number(l.ndshBreakdown.accident)).toFixed(2)).toBe(l.employerNdsh);
    });

    it('pensioner line: taxable uses only its own employee NDSh', () => {
      const l = calcLine({ ...base, baseSalary: '1500000.00' }, P, T('22011'), '0.5');
      expect(l.employeeNdsh).toBe('12000.00');
      expect(l.employerNdsh).toBe('22500.00');
    });
  });
  describe('vacation pay', () => {
    const h = (year: number, month: number, gross: string, vacationPay: string, workedDays: string) => ({ year, month, gross, vacationPay, workedDays });

    it('fallback: no history -> baseSalary / scheduledDays', () => {
      const r = calcAverageWage([], '1000000.00', 22, 12);
      expect(r).toMatchObject({ isFallback: true, dailyAverage: '45454.55', totalWage: '0.00', totalDays: '0', months: [] });
    });

    it('fallback when history has zero worked days', () => {
      const r = calcAverageWage([h(2026, 1, '0.00', '0.00', '0')], '1000000.00', 20, 12);
      expect(r.isFallback).toBe(true);
      expect(r.dailyAverage).toBe('50000.00');
    });

    it('history average excludes earlier vacationPay from wage', () => {
      const r = calcAverageWage([h(2026, 1, '1000000.00', '0.00', '22'), h(2026, 2, '1300000.00', '300000.00', '17')], '9999999.00', 22, 12);
      expect(r.isFallback).toBe(false);
      expect(r.totalWage).toBe('2000000.00');
      expect(r.totalDays).toBe('39');
      expect(r.dailyAverage).toBe('51282.05');
      expect(r.months.map((m) => m.month)).toEqual([2, 1]);
      expect(r.months[0].wage).toBe('1000000.00');
    });

    it('uses only the latest 12 months', () => {
      const rows = Array.from({ length: 14 }, (_, i) => h(2025 + Math.floor(i / 12), (i % 12) + 1, i < 2 ? '9000000.00' : '1000000.00', '0.00', '20'));
      const r = calcAverageWage(rows, '1.00', 20, 12);
      expect(r.months).toHaveLength(12);
      expect(r.totalWage).toBe('12000000.00');
      expect(r.dailyAverage).toBe('50000.00');
    });

    it('days check: worked + vacation <= scheduled', () => {
      expect(daysWithinSchedule('17', '5', 22)).toBe(true);
      expect(daysWithinSchedule('17.5', '5', 22)).toBe(false);
      expect(daysWithinSchedule('0', '23', 22)).toBe(false);
    });

    it('vacationPay = round2(avg x days) HALF_UP, included in gross and NDSh/PIT base', () => {
      const l = calcLine({ ...base, workedDays: '17', vacationDays: '5', averageDailyWage: '45454.55' }, P, T01001, '0.5');
      expect(l.earned).toBe('772727.27');
      expect(l.vacationPay).toBe('227272.75');
      expect(l.gross).toBe('1000000.02');
      expect(l.ndshBase).toBe('1000000.02');
      const r = calcLine({ ...base, workedDays: '22', vacationDays: '0.5', averageDailyWage: '0.05' }, P, T01001, '0.5');
      expect(r.vacationPay).toBe('0.03');
    });

    it('vacationDays = 0 ignores averageDailyWage', () => {
      const l = calcLine({ ...base, averageDailyWage: '50000.00' }, P, T01001, '0.5');
      expect(l.vacationPay).toBe('0.00');
      expect(l.averageDailyWage).toBe('0.00');
      expect(l.gross).toBe('1000000.00');
    });
  });
});
