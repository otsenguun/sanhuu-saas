import Decimal from 'decimal.js';
import type { DepreciationMethod } from '@sanhuu/shared';

/**
 * Үндсэн хөрөнгийн элэгдлийн цэвэр тооцоо (mock). Гэрээний шулуун шугамын томьёо.
 * АНХААР: declining_balance-ийг mock-д шулуун шугамаар тооцно (жинхэнэ backend бууруулах үлдэгдлээр тооцно).
 */
export type DepInput = {
  cost: string;
  salvageValue: string;
  method: DepreciationMethod;
  decliningFactor: string;
  usefulLifeMonths: number;
  taxUsefulLifeMonths: number;
  inServiceDate: string;
  openingPeriod: string | null;
  openingAccumulatedDepreciation: string;
  openingTaxAccumulatedDepreciation: string;
};

const MAX_ROWS = 1300;

export const monthIndex = (ym: string): number => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
export const fromMonthIndex = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
export const addMonths = (ym: string, n: number): string => fromMonthIndex(monthIndex(ym) + n);
export const periodOf = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;

/** inServiceDate-ийн дараагийн сар; openingPeriod өгсөн бол max(эхлэх сар, openingPeriod + 1) */
export function startPeriodOf(inServiceDate: string, openingPeriod: string | null): string {
  const start = addMonths(inServiceDate.slice(0, 7), 1);
  if (!openingPeriod) return start;
  const afterOpening = addMonths(openingPeriod, 1);
  return monthIndex(afterOpening) > monthIndex(start) ? afterOpening : start;
}

const round2 = (d: Decimal): Decimal => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const slAccumulated = (base: Decimal, life: number, n: number): Decimal =>
  n <= 0 ? new Decimal(0) : Decimal.min(base, round2(base.times(n).div(life)));

/** S(M)-ийн n-ийг ЖИНХЭНЭ эхлэх сараас (ашиглалтад орсны дараа сар) тоолно — эхний үлдэгдэл n-ийг шилжүүлэхгүй */
const monthsFromStart = (a: DepInput, period: string): number =>
  monthIndex(period) - monthIndex(startPeriodOf(a.inServiceDate, null)) + 1;

/** Төлөвлөгөөт хуримтлал S(M) — санхүүгийн */
export function plannedAccumulated(a: DepInput, period: string): Decimal {
  return slAccumulated(new Decimal(a.cost).minus(a.salvageValue), a.usefulLifeMonths, monthsFromStart(a, period));
}

/** Татварын төлөвлөгөөт хуримтлал: суурь = cost, үлдэх өртөггүй */
export function plannedTaxAccumulated(a: DepInput, period: string): Decimal {
  return slAccumulated(new Decimal(a.cost), a.taxUsefulLifeMonths, monthsFromStart(a, period));
}

/** Сар M-ийн элэгдэл = S(M) − одоогийн хуримтлал (opening + өмнөх posted); ≤ 0 бол 0 */
export function monthAmounts(
  a: DepInput,
  period: string,
  accumulated: Decimal.Value,
  taxAccumulated: Decimal.Value,
): { amount: Decimal; taxAmount: Decimal } {
  const zero = new Decimal(0);
  return {
    amount: Decimal.max(zero, plannedAccumulated(a, period).minus(accumulated)),
    taxAmount: Decimal.max(zero, plannedTaxAccumulated(a, period).minus(taxAccumulated)),
  };
}

export type ScheduleRowOut = {
  period: string;
  amount: string;
  accumulated: string;
  netBookValue: string;
  taxAmount: string;
  taxAccumulated: string;
  posted: boolean;
};

/**
 * Төлөвлөгөөт хуваарь. `posted` — бодогдсон сарууд (бодит дүнтэй). `endBefore` — энэ сараас өмнөх хүртэл (данснаас хассан үед).
 */
export function buildSchedule(
  a: DepInput,
  posted: Map<string, { amount: string; taxAmount: string }>,
  endBefore?: string,
): ScheduleRowOut[] {
  const base = new Decimal(a.cost).minus(a.salvageValue);
  const cost = new Decimal(a.cost);
  let acc = new Decimal(a.openingAccumulatedDepreciation);
  let tax = new Decimal(a.openingTaxAccumulatedDepreciation);
  const lastPosted = [...posted.keys()].sort().pop() ?? '';
  const start = startPeriodOf(a.inServiceDate, a.openingPeriod);
  const rows: ScheduleRowOut[] = [];
  for (let i = 0; i < MAX_ROWS; i++) {
    const period = addMonths(start, i);
    if (endBefore && monthIndex(period) >= monthIndex(endBefore)) break;
    const p = posted.get(period);
    if (!p && acc.gte(base) && tax.gte(cost) && period > lastPosted) break;
    const amt = p ? { amount: new Decimal(p.amount), taxAmount: new Decimal(p.taxAmount) } : monthAmounts(a, period, acc, tax);
    acc = acc.plus(amt.amount);
    tax = tax.plus(amt.taxAmount);
    if (!p && amt.amount.isZero() && amt.taxAmount.isZero()) continue;
    rows.push({
      period,
      amount: amt.amount.toFixed(2),
      accumulated: acc.toFixed(2),
      netBookValue: cost.minus(acc).toFixed(2),
      taxAmount: amt.taxAmount.toFixed(2),
      taxAccumulated: tax.toFixed(2),
      posted: !!p,
    });
  }
  return rows;
}
