import Decimal from 'decimal.js';

/**
 * Элэгдлийн цэвэр тооцоо (DB-гүй). Мөнгө Decimal (ROUND_HALF_UP), сар 'YYYY-MM'.
 * Дүрмийн эх сурвалж: packages/shared/src/contracts/fixed-assets.ts «Элэгдлийн тооцоо».
 */
const D = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
export const d = (v: Decimal.Value): Decimal => new D(v);
export const round2 = (v: Decimal.Value): Decimal => new D(v).toDecimalPlaces(2, D.ROUND_HALF_UP);
export const fmt = (v: Decimal.Value): string => round2(v).toFixed(2);

// ───────────── Сарын арифметик ─────────────

export const periodIndex = (ym: string): number => Number(ym.slice(0, 4)) * 12 + (Number(ym.slice(5, 7)) - 1);
export const fromIndex = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
export const addMonths = (ym: string, n: number): string => fromIndex(periodIndex(ym) + n);
/** b − a (сараар) */
export const monthsBetween = (a: string, b: string): number => periodIndex(b) - periodIndex(a);
export const toPeriod = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;
export const monthOfDate = (date: string): string => date.slice(0, 7);
export const lastDayOfMonth = (year: number, month: number): string => {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${toPeriod(year, month)}-${String(day).padStart(2, '0')}`;
};

// ───────────── Хөрөнгийн оролт ─────────────

export interface DepreciableAsset {
  cost: string;
  salvageValue: string;
  method: 'straight_line' | 'declining_balance';
  decliningFactor: string;
  usefulLifeMonths: number;
  taxUsefulLifeMonths: number;
  openingAccumulatedDepreciation: string;
  openingTaxAccumulatedDepreciation: string;
  /** YYYY-MM */
  openingPeriod: string | null;
  /** YYYY-MM-DD */
  inServiceDate: string;
}

/** Анхны эхлэх сар = ашиглалтад орсон сарын ДАРААГИЙН сар (n = 1) */
export const baseStartPeriod = (inServiceDate: string): string => addMonths(monthOfDate(inServiceDate), 1);

/** Бодит эхлэх сар = max(эхлэх сар, openingPeriod + 1) */
export function startPeriod(a: Pick<DepreciableAsset, 'inServiceDate' | 'openingPeriod'>): string {
  const base = baseStartPeriod(a.inServiceDate);
  if (!a.openingPeriod) return base;
  const afterOpening = addMonths(a.openingPeriod, 1);
  return periodIndex(afterOpening) > periodIndex(base) ? afterOpening : base;
}

// ───────────── Шулуун шугам ─────────────

/** S(n) = min(суурь, round2(суурь × n / хугацаа)); n ≤ 0 → 0 */
export function straightLineAccumulated(base: Decimal.Value, lifeMonths: number, n: number): Decimal {
  if (n <= 0) return d(0);
  const b = d(base);
  const v = round2(b.mul(n).div(lifeMonths));
  return Decimal.min(b, v);
}

// ───────────── Бууруулах үлдэгдэл ─────────────

/**
 * Нэг сарын дүн: DB = NBV × factor / life; SL = (NBV − salvage) / үлдсэн сар; round2(max); NBV < salvage болгохгүй.
 * remaining — энэ сарыг оруулсан үлдсэн сар; ≤ 1 бол үлдэгдлийг бүрэн бодно.
 */
export function decliningMonthAmount(
  nbv: Decimal.Value,
  salvage: Decimal.Value,
  factor: Decimal.Value,
  lifeMonths: number,
  remaining: number,
): Decimal {
  const room = d(nbv).minus(salvage);
  if (room.lte(0) || remaining <= 0) return d(0);
  if (remaining <= 1) return round2(room);
  const db = d(nbv).mul(factor).div(lifeMonths);
  const sl = room.div(remaining);
  return Decimal.min(round2(Decimal.max(db, sl)), round2(room));
}

// ───────────── Хуваарь ─────────────

export interface ScheduleRow {
  period: string;
  amount: Decimal;
  accumulated: Decimal;
  netBookValue: Decimal;
  taxAmount: Decimal;
  taxAccumulated: Decimal;
}

/**
 * Сар бүрийн төлөвлөгөө (бодит эхлэх сараас эхлээд санхүүгийн ба татварын элэгдэл дуустал, эсвэл `until` хүртэл).
 * accumulated/taxAccumulated нь эхний үлдэгдлийг агуулна. Дүн = max(0, S(M) − өмнөх хуримтлал).
 */
export function buildSchedule(a: DepreciableAsset, until?: string): ScheduleRow[] {
  const cost = d(a.cost);
  const salvage = d(a.salvageValue);
  const base = cost.minus(salvage);
  const life = a.usefulLifeMonths;
  const taxLife = a.taxUsefulLifeMonths;
  const baseStart = baseStartPeriod(a.inServiceDate);
  const start = startPeriod(a);
  const lastFin = addMonths(baseStart, life - 1);
  const lastTax = addMonths(baseStart, taxLife - 1);
  let end = periodIndex(lastFin) > periodIndex(lastTax) ? lastFin : lastTax;
  if (until && periodIndex(until) < periodIndex(end)) end = until;

  let acc = d(a.openingAccumulatedDepreciation);
  let taxAcc = d(a.openingTaxAccumulatedDepreciation);
  const rows: ScheduleRow[] = [];
  for (let i = periodIndex(start); i <= periodIndex(end); i++) {
    const period = fromIndex(i);
    const n = i - periodIndex(baseStart) + 1;
    let target: Decimal;
    if (a.method === 'straight_line') {
      target = straightLineAccumulated(base, life, n);
    } else {
      const remaining = life - (n - 1); // энэ сарыг оруулсан үлдсэн сар
      const amt = decliningMonthAmount(cost.minus(acc), salvage, a.decliningFactor, life, remaining);
      target = acc.plus(amt);
    }
    const amount = Decimal.max(0, target.minus(acc));
    acc = acc.plus(amount);

    const taxTarget = straightLineAccumulated(cost, taxLife, n);
    const taxAmount = Decimal.max(0, taxTarget.minus(taxAcc));
    taxAcc = taxAcc.plus(taxAmount);

    rows.push({ period, amount, accumulated: acc, netBookValue: cost.minus(acc), taxAmount, taxAccumulated: taxAcc });
  }
  return rows;
}

/** M сарын эцсийн төлөвлөгөөт хуримтлал (санхүүгийн, татварын) — эхний үлдэгдлээс доош буухгүй */
export function plannedAccumulated(a: DepreciableAsset, period: string): { accumulated: Decimal; taxAccumulated: Decimal } {
  const rows = buildSchedule(a, period);
  const last = rows[rows.length - 1];
  if (!last) {
    return { accumulated: d(a.openingAccumulatedDepreciation), taxAccumulated: d(a.openingTaxAccumulatedDepreciation) };
  }
  return { accumulated: last.accumulated, taxAccumulated: last.taxAccumulated };
}

/** Run-д: M сард хөрөнгийн бодох дүн = max(0, S(M) − одоогийн хуримтлал) */
export function chargeFor(
  a: DepreciableAsset,
  period: string,
  alreadyAccumulated: Decimal.Value,
  alreadyTaxAccumulated: Decimal.Value,
): { amount: Decimal; taxAmount: Decimal; accumulatedAfter: Decimal; taxAccumulatedAfter: Decimal } {
  const p = plannedAccumulated(a, period);
  const amount = Decimal.max(0, p.accumulated.minus(alreadyAccumulated));
  const taxAmount = Decimal.max(0, p.taxAccumulated.minus(alreadyTaxAccumulated));
  return {
    amount,
    taxAmount,
    accumulatedAfter: d(alreadyAccumulated).plus(amount),
    taxAccumulatedAfter: d(alreadyTaxAccumulated).plus(taxAmount),
  };
}
