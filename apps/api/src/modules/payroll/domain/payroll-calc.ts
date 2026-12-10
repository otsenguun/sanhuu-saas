import Decimal from 'decimal.js';
import type { InsuredType, NdshBreakdown, PitBracket, PitCreditBracket } from '@sanhuu/shared';

/**
 * Цалингийн цэвэр тооцоо (DB-гүй). Мөнгө Decimal (ROUND_HALF_UP), бүрэлдэхүүн бүрийг тус тусад нь round2.
 * Дүрмийн эх сурвалж: packages/shared/src/contracts/payroll.ts «Тооцоо».
 */
const D = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
export const d = (v: Decimal.Value): Decimal => new D(v);
export const round2 = (v: Decimal.Value): Decimal => new D(v).toDecimalPlaces(2, D.ROUND_HALF_UP);
export const fmt = (v: Decimal.Value): string => round2(v).toFixed(2);

const pad = (n: number): string => String(n).padStart(2, '0');
export const monthStart = (year: number, month: number): string => `${year}-${pad(month)}-01`;
export const monthEnd = (year: number, month: number): string =>
  `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;

const toUtc = (date: string): number => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));

/** [from, to] (хоёуланг оруулан) хоорондох Даваа-Баасан өдрийн тоо */
export function weekdaysBetween(from: string, to: string): number {
  const a = toUtc(from);
  const b = toUtc(to);
  if (b < a) return 0;
  let n = 0;
  for (let t = a; t <= b; t += 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

export const weekdaysInMonth = (year: number, month: number): number => weekdaysBetween(monthStart(year, month), monthEnd(year, month));

/** Ажилтан тухайн сард цалинжих эсэх: сарын эцэс хүртэл ажилд орсон, сарын эхээс өмнө гараагүй, идэвхтэй */
export function isEligibleInMonth(
  e: { hireDate: string; terminationDate: string | null; isActive: boolean },
  year: number,
  month: number,
): boolean {
  return e.isActive && e.hireDate <= monthEnd(year, month) && (!e.terminationDate || e.terminationDate >= monthStart(year, month));
}

/**
 * Анхдагч ажилласан өдөр: ажилсан цонх (ажилд орсон..гарсан ∩ сар) доторх Да-Ба өдөр.
 * Бүтэн сар бол scheduledDays. scheduledDays нь сарын Да-Ба өдрөөс ялгаатай бол пропорциональ (2 орон).
 */
export function defaultWorkedDays(
  year: number,
  month: number,
  scheduledDays: number,
  hireDate: string,
  terminationDate: string | null,
): string {
  const ms = monthStart(year, month);
  const me = monthEnd(year, month);
  const from = hireDate > ms ? hireDate : ms;
  const to = terminationDate && terminationDate < me ? terminationDate : me;
  if (from === ms && to === me) return String(scheduledDays);
  const inWindow = weekdaysBetween(from, to);
  const all = weekdaysInMonth(year, month);
  const v = all === scheduledDays ? d(inWindow) : round2(d(scheduledDays).mul(inWindow).div(all));
  const capped = v.gt(scheduledDays) ? d(scheduledDays) : v;
  return capped.isInteger() ? capped.toFixed(0) : capped.toFixed(2);
}

/** Шатлалт ХХОАТ: шатлал бүр өөрийн хэсэгт ногдох орлогод хувиа ногдуулна */
export function progressivePit(taxable: Decimal.Value, brackets: PitBracket[]): Decimal {
  const t = d(taxable);
  let prev = d(0);
  let total = d(0);
  for (const b of brackets) {
    if (t.lte(prev)) break;
    const top = b.upTo === null ? t : Decimal.min(t, d(b.upTo));
    const slice = top.minus(prev);
    if (slice.gt(0)) total = total.plus(slice.mul(b.rate).div(100));
    if (b.upTo === null) break;
    prev = d(b.upTo);
  }
  return round2(total);
}

/** gross-ийн шатлалд харгалзах хөнгөлөлт (upTo оруулаад; null = хязгааргүй) */
export function creditForGross(gross: Decimal.Value, credits: PitCreditBracket[]): Decimal {
  const g = d(gross);
  for (const c of credits) {
    if (c.upTo === null || g.lte(c.upTo)) return d(c.credit);
  }
  return d(0);
}

export interface CalcParams {
  minimumWage: string;
  ndshCeilingMultiplier: number;
  pitBrackets: PitBracket[];
  pitCredits: PitCreditBracket[];
}

export interface CalcInput {
  baseSalary: string;
  workedDays: string;
  scheduledDays: number;
  overtime: string;
  bonus: string;
  otherAdditions: string;
  /** Ээлжийн амралтын ажлын өдөр ба хэрэглэх дундаж өдрийн цалин (дуудагч averageWage-аас гаргана) */
  vacationDays: string;
  averageDailyWage: string;
  advance: string;
  otherDeductions: string;
  ndshInsured: boolean;
  pitCreditEligible: boolean;
}

export interface CalcResult {
  earned: string;
  averageDailyWage: string;
  vacationPay: string;
  gross: string;
  ndshBase: string;
  employeeNdsh: string;
  employerNdsh: string;
  ndshBreakdown: NdshBreakdown;
  pitBeforeCredit: string;
  pitCredit: string;
  pit: string;
  /** Сөрөг байж болно — дуудагч 400 болгоно */
  net: string;
}

const COMPONENTS = ['pension', 'benefit', 'unemployment', 'health'] as const;
export type NdshType = Pick<InsuredType, 'rates' | 'accident'>;

/** Даатгуулагчийн төрлийн хувиар бүрэлдэхүүн тус бүрийг round2 хийж НДШ-ийн задаргаа гаргана */
export function calcNdsh(ndshBase: Decimal.Value, type: NdshType, accidentRate: string): { employee: Decimal; employer: Decimal; breakdown: NdshBreakdown } {
  const base = d(ndshBase);
  const b = {} as NdshBreakdown;
  let employee = d(0);
  let employer = d(0);
  for (const c of COMPONENTS) {
    const er = round2(base.mul(type.rates[c].employer).div(100));
    const ee = round2(base.mul(type.rates[c].employee).div(100));
    b[c] = { employer: fmt(er), employee: fmt(ee) };
    employer = employer.plus(er);
    employee = employee.plus(ee);
  }
  const acc = type.accident ? round2(base.mul(accidentRate).div(100)) : d(0);
  b.accident = fmt(acc);
  return { employee, employer: employer.plus(acc), breakdown: b };
}

export function calcLine(i: CalcInput, p: CalcParams, type: NdshType, accidentRate: string): CalcResult {
  const earned = round2(d(i.baseSalary).mul(i.workedDays).div(i.scheduledDays));
  const vDays = d(i.vacationDays);
  const averageDailyWage = vDays.gt(0) ? round2(i.averageDailyWage) : d(0);
  const vacationPay = round2(averageDailyWage.mul(vDays));
  const gross = round2(earned.plus(i.overtime).plus(i.bonus).plus(i.otherAdditions).plus(vacationPay));
  const ceiling = d(p.minimumWage).mul(p.ndshCeilingMultiplier);
  const ndshBase = i.ndshInsured ? Decimal.min(gross, ceiling) : d(0);
  const ndsh = calcNdsh(ndshBase, type, accidentRate);
  const employeeNdsh = ndsh.employee;
  const employerNdsh = ndsh.employer;
  const taxable = gross.minus(employeeNdsh);
  const pitBeforeCredit = progressivePit(taxable, p.pitBrackets);
  const pitCredit = i.pitCreditEligible ? round2(Decimal.min(creditForGross(gross, p.pitCredits), pitBeforeCredit)) : d(0);
  const pit = pitBeforeCredit.minus(pitCredit);
  const net = gross.minus(employeeNdsh).minus(pit).minus(i.advance).minus(i.otherDeductions);
  return {
    earned: fmt(earned),
    averageDailyWage: fmt(averageDailyWage),
    vacationPay: fmt(vacationPay),
    gross: fmt(gross),
    ndshBase: fmt(ndshBase),
    employeeNdsh: fmt(employeeNdsh),
    employerNdsh: fmt(employerNdsh),
    ndshBreakdown: ndsh.breakdown,
    pitBeforeCredit: fmt(pitBeforeCredit),
    pitCredit: fmt(pitCredit),
    pit: fmt(pit),
    net: fmt(net),
  };
}

/** workedDays + vacationDays <= scheduledDays эсэх */
export const daysWithinSchedule = (workedDays: string, vacationDays: string, scheduledDays: number): boolean =>
  d(workedDays).plus(vacationDays).lte(scheduledDays);

/** Өмнөх батлагдсан run дахь ажилтны нэг мөр (дундаж цалинд) */
export interface WageHistoryRow {
  year: number;
  month: number;
  gross: string;
  vacationPay: string;
  workedDays: string;
}

export interface AverageWageCalc {
  months: { year: number; month: number; wage: string; workedDays: string }[];
  totalWage: string;
  totalDays: string;
  dailyAverage: string;
  isFallback: boolean;
}

/**
 * Дундаж өдрийн цалин. history = өмнөх БАТЛАГДСАН run-уудын мөр (дуудагч шүүнэ); энд шинэ нь эхэндээ эрэмбэлж
 * хамгийн сүүлийн `limit`-ийг авна. totalWage = Σ(gross − vacationPay), totalDays = Σ workedDays.
 * totalDays = 0 бол baseSalary / scheduledDays (fallback).
 */
export function calcAverageWage(history: WageHistoryRow[], baseSalary: string, fallbackScheduledDays: number, limit: number): AverageWageCalc {
  const used = [...history].sort((a, b) => b.year - a.year || b.month - a.month).slice(0, limit);
  const months = used.map((h) => ({ year: h.year, month: h.month, wage: fmt(d(h.gross).minus(h.vacationPay)), workedDays: h.workedDays }));
  const totalWage = months.reduce((s, m) => s.plus(m.wage), d(0));
  const totalDays = months.reduce((s, m) => s.plus(m.workedDays), d(0));
  const isFallback = !totalDays.gt(0);
  const dailyAverage = isFallback ? round2(d(baseSalary).div(fallbackScheduledDays)) : round2(totalWage.div(totalDays));
  return { months, totalWage: fmt(totalWage), totalDays: totalDays.toString(), dailyAverage: fmt(dailyAverage), isFallback };
}

export interface TotalsInput {
  gross: string;
  employeeNdsh: string;
  employerNdsh: string;
  pit: string;
  advance: string;
  otherDeductions: string;
  net: string;
}
export function sumTotals(lines: TotalsInput[]): TotalsInput {
  const keys = ['gross', 'employeeNdsh', 'employerNdsh', 'pit', 'advance', 'otherDeductions', 'net'] as const;
  const out = {} as TotalsInput;
  for (const k of keys) out[k] = fmt(lines.reduce((s, l) => s.plus(l[k]), d(0)));
  return out;
}
