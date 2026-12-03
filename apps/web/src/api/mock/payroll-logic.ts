import Decimal from 'decimal.js';
import type { PayrollParameters } from '@sanhuu/shared';

/**
 * Цалингийн цэвэр тооцоо (mock). Гэрээний томьёо (packages/shared/src/contracts/payroll.ts):
 * бүх дүн round2 ROUND_HALF_UP.
 */
export const round2 = (d: Decimal.Value): Decimal => new Decimal(d).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const D = (v: Decimal.Value): Decimal => new Decimal(v);

/** apps/api/src/modules/payroll/parameters/parameters.seed.ts-тэй ижил утга (ТАМААГЛАЛ) */
export const STATUTORY_PARAMETERS: PayrollParameters[] = [
  {
    effectiveFrom: '2025-01-01',
    minimumWage: '792000.00',
    ndshCeilingMultiplier: 10,
    employeeNdshRate: '11.5',
    employerNdshRate: '12.5',
    pitBrackets: [
      { upTo: '10000000.00', rate: '10' },
      { upTo: '15000000.00', rate: '15' },
      { upTo: null, rate: '20' },
    ],
    pitCredits: [
      { upTo: '500000.00', credit: '20000.00' },
      { upTo: '1000000.00', credit: '18000.00' },
      { upTo: '1500000.00', credit: '16000.00' },
      { upTo: '2000000.00', credit: '14000.00' },
      { upTo: '2500000.00', credit: '12000.00' },
      { upTo: '3000000.00', credit: '10000.00' },
      { upTo: null, credit: '0.00' },
    ],
    unverified: true,
    note: 'Баталгаажаагүй: НДШ-ийн хувь, ХХОАТ-ын шатлал ба хөнгөлөлтийг албан ёсны эх сурвалжаар шалгана',
  },
];

/** Тухайн огноонд хүчинтэй үзүүлэлт (хамгийн сүүлийн effectiveFrom <= date; байхгүй бол хамгийн эхнийх) */
export function parametersFor(date: string): PayrollParameters {
  const sorted = [...STATUTORY_PARAMETERS].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return sorted.filter((p) => p.effectiveFrom <= date).pop() ?? sorted[0];
}

const isoOf = (y: number, m: number, d: number): string => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** [from, to] (ISO, оруулаад) мужийн Да-Ба өдрийн тоо */
export function weekdaysBetween(from: string, to: string): number {
  if (from > to) return 0;
  let n = 0;
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

export const weekdaysInMonth = (year: number, month: number): number => weekdaysBetween(isoOf(year, month, 1), isoOf(year, month, daysInMonth(year, month)));

/** Ажилтны сарын ажиллах өдөр (ажилд орсон/гарсан сард пропорциональ); scheduledDays-аас хэтрэхгүй */
export function defaultWorkedDays(year: number, month: number, scheduledDays: number, hireDate: string, terminationDate: string | null): number {
  const start = isoOf(year, month, 1);
  const end = isoOf(year, month, daysInMonth(year, month));
  const from = hireDate > start ? hireDate : start;
  const to = terminationDate && terminationDate < end ? terminationDate : end;
  if (from === start && to === end) return scheduledDays;
  return Math.min(scheduledDays, weekdaysBetween(from, to));
}

export type LineCalcInput = {
  baseSalary: Decimal.Value;
  workedDays: Decimal.Value;
  scheduledDays: number;
  overtime: Decimal.Value;
  bonus: Decimal.Value;
  otherAdditions: Decimal.Value;
  advance: Decimal.Value;
  otherDeductions: Decimal.Value;
  ndshInsured: boolean;
  pitCreditEligible: boolean;
};

export type LineCalc = {
  earned: string;
  gross: string;
  ndshBase: string;
  employeeNdsh: string;
  employerNdsh: string;
  pitBeforeCredit: string;
  pitCredit: string;
  pit: string;
  net: string;
};

/** Сарын татвар ногдох орлогын прогрессив ХХОАТ (шатлал бүрийн хэсэгт тухайн хувь) */
export function progressivePit(taxable: Decimal.Value, brackets: PayrollParameters['pitBrackets']): Decimal {
  const t = D(taxable);
  let lower = D(0);
  let sum = D(0);
  for (const b of brackets) {
    const upper = b.upTo === null ? null : D(b.upTo);
    const top = upper === null ? t : Decimal.min(t, upper);
    const part = top.minus(lower);
    if (part.gt(0)) sum = sum.plus(part.times(b.rate).div(100));
    if (upper === null || t.lte(upper)) break;
    lower = upper;
  }
  return round2(sum);
}

/** gross-ийн шатлалд харгалзах хөнгөлөлт (upTo оруулаад) */
export function creditFor(gross: Decimal.Value, credits: PayrollParameters['pitCredits']): Decimal {
  const g = D(gross);
  for (const c of credits) if (c.upTo === null || g.lte(c.upTo)) return D(c.credit);
  return D(0);
}

/** net сөрөг байж болно — дуудагч (400) шалгана */
export function calcLine(params: PayrollParameters, employerRate: string, i: LineCalcInput): LineCalc {
  const earned = round2(D(i.baseSalary).times(i.workedDays).div(i.scheduledDays));
  const gross = earned.plus(i.overtime).plus(i.bonus).plus(i.otherAdditions);
  const ceiling = D(params.minimumWage).times(params.ndshCeilingMultiplier);
  const ndshBase = i.ndshInsured ? Decimal.min(gross, ceiling) : D(0);
  const employeeNdsh = round2(ndshBase.times(params.employeeNdshRate).div(100));
  const employerNdsh = round2(ndshBase.times(employerRate).div(100));
  const taxable = gross.minus(employeeNdsh);
  const pitBeforeCredit = progressivePit(taxable, params.pitBrackets);
  const pitCredit = i.pitCreditEligible ? Decimal.min(creditFor(gross, params.pitCredits), pitBeforeCredit) : D(0);
  const pit = pitBeforeCredit.minus(pitCredit);
  const net = gross.minus(employeeNdsh).minus(pit).minus(i.advance).minus(i.otherDeductions);
  const f = (d: Decimal): string => d.toFixed(2);
  return {
    earned: f(earned),
    gross: f(gross),
    ndshBase: f(ndshBase),
    employeeNdsh: f(employeeNdsh),
    employerNdsh: f(employerNdsh),
    pitBeforeCredit: f(pitBeforeCredit),
    pitCredit: f(pitCredit),
    pit: f(pit),
    net: f(net),
  };
}
