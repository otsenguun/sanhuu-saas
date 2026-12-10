import Decimal from 'decimal.js';
import type { InsuredType, NdshBreakdown, NdshComponent, PayrollParameters } from '@sanhuu/shared';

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

/** apps/api/src/modules/payroll/parameters/insured-types.seed.ts-тэй ижил утга (НДЕГ, 2025-10-13) */
export const INSURED_TYPES_SOURCE = 'НДЕГ, даатгуулагчийн төрлийн код (2025-10-13)';
const Z: [string, string] = ['0', '0'];
const PENSION: [string, string] = ['8.5', '8.5'];
const BENEFIT: [string, string] = ['1.0', '0.8'];
const UNEMPLOYMENT: [string, string] = ['0.5', '0.2'];
const HEALTH: [string, string] = ['2.0', '2.0'];
const mkType = (code: string, name: string, pension: [string, string], benefit: [string, string], unemployment: [string, string], health: [string, string], accident: boolean): InsuredType => {
  const pair = ([employer, employee]: [string, string]) => ({ employer, employee });
  return { code, name, base: 'wage', rates: { pension: pair(pension), benefit: pair(benefit), unemployment: pair(unemployment), health: pair(health) }, accident, effectiveFrom: '2025-01-01' };
};
export const INSURED_TYPES: InsuredType[] = [
  mkType('01001', 'Хөдөлмөрийн гэрээний дагуу ажиллаж байгаа үндсэн ажилтан', PENSION, BENEFIT, UNEMPLOYMENT, HEALTH, true),
  mkType('02001', 'Иргэний хуульд заасан ажил гүйцэтгэх, хөлсөөр ажиллах болон бусад гэрээгээр ажиллагч', PENSION, BENEFIT, Z, HEALTH, false),
  mkType('22001', 'Өндөр насны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлнө)', PENSION, BENEFIT, Z, Z, true),
  mkType('22011', 'Өндөр насны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлөхгүй)', Z, BENEFIT, Z, Z, true),
  mkType('22021', 'Цэргийн алба хаасны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлнө)', PENSION, BENEFIT, Z, Z, true),
  mkType('22031', 'Цэргийн алба хаасны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлөхгүй)', Z, BENEFIT, Z, Z, true),
  mkType('23001', 'Эрх бүхий байгууллагаас сертификат аваагүй БНСУ-ын иргэн', PENSION, BENEFIT, UNEMPLOYMENT, HEALTH, true),
  mkType('24001', 'Эрх бүхий байгууллагаас сертификат авсан БНСУ-ын иргэн', Z, BENEFIT, UNEMPLOYMENT, HEALTH, true),
  mkType('40001', 'Үндсэн ажлаас гадуур зэрэгцсэн хөдөлмөрийн гэрээгээр ажиллаж байгаа ажилтан', PENSION, Z, Z, HEALTH, false),
  mkType('70011', 'Хөдөлмөрийн чадвар алдсаны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлөхгүй)', Z, BENEFIT, Z, Z, true),
];

export const insuredTypesFor = (date: string): InsuredType[] => INSURED_TYPES.filter((t) => t.effectiveFrom <= date);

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
  /** Ээлжийн амралтын олговор (gross-д орно) */
  vacationPay?: Decimal.Value;
  advance: Decimal.Value;
  otherDeductions: Decimal.Value;
  ndshInsured: boolean;
  pitCreditEligible: boolean;
};

export type LineCalc = {
  earned: string;
  gross: string;
  ndshBase: string;
  insuredTypeCode: string;
  accidentRate: string;
  ndshBreakdown: NdshBreakdown;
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

const COMPONENTS: NdshComponent[] = ['pension', 'benefit', 'unemployment', 'health'];

/** net сөрөг байж болно — дуудагч (400) шалгана. accidentRate = ажилтны override ?? компанийн анхдагч (дуудагч шийднэ) */
export function calcLine(params: PayrollParameters, type: InsuredType, accidentRate: string, i: LineCalcInput): LineCalc {
  const earned = round2(D(i.baseSalary).times(i.workedDays).div(i.scheduledDays));
  const gross = earned.plus(i.overtime).plus(i.bonus).plus(i.otherAdditions).plus(i.vacationPay ?? 0);
  const ceiling = D(params.minimumWage).times(params.ndshCeilingMultiplier);
  const ndshBase = i.ndshInsured ? Decimal.min(gross, ceiling) : D(0);
  const f = (d: Decimal): string => d.toFixed(2);
  const part = (rate: string): Decimal => round2(ndshBase.times(rate).div(100));
  const bd = {} as Record<NdshComponent, { employer: string; employee: string }>;
  let employeeNdsh = D(0);
  let employerNdsh = D(0);
  for (const c of COMPONENTS) {
    const er = part(type.rates[c].employer);
    const ee = part(type.rates[c].employee);
    bd[c] = { employer: f(er), employee: f(ee) };
    employerNdsh = employerNdsh.plus(er);
    employeeNdsh = employeeNdsh.plus(ee);
  }
  const accident = type.accident ? part(accidentRate) : D(0);
  employerNdsh = employerNdsh.plus(accident);
  const taxable = gross.minus(employeeNdsh);
  const pitBeforeCredit = progressivePit(taxable, params.pitBrackets);
  const pitCredit = i.pitCreditEligible ? Decimal.min(creditFor(gross, params.pitCredits), pitBeforeCredit) : D(0);
  const pit = pitBeforeCredit.minus(pitCredit);
  const net = gross.minus(employeeNdsh).minus(pit).minus(i.advance).minus(i.otherDeductions);
  return {
    earned: f(earned),
    gross: f(gross),
    ndshBase: f(ndshBase),
    insuredTypeCode: type.code,
    accidentRate,
    ndshBreakdown: { ...bd, accident: f(accident) },
    employeeNdsh: f(employeeNdsh),
    employerNdsh: f(employerNdsh),
    pitBeforeCredit: f(pitBeforeCredit),
    pitCredit: f(pitCredit),
    pit: f(pit),
    net: f(net),
  };
}
