import Decimal from 'decimal.js';

/**
 * Бараа материалын өртгийн цэвэр (pure) логик. JS number хэзээ ч ашиглахгүй — зөвхөн decimal.js.
 * Дүн: 2 орон, нэгж өртөг: 6 орон (ROUND_HALF_UP).
 */
const D = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;
export const d = (v: Decimal.Value): Decimal => new D(v);

export const round2 = (v: Decimal.Value): Decimal => new D(v).toDecimalPlaces(2, D.ROUND_HALF_UP);
export const round6 = (v: Decimal.Value): Decimal => new D(v).toDecimalPlaces(6, D.ROUND_HALF_UP);
export const fmtMoney = (v: Decimal.Value): string => round2(v).toFixed(2);
export const fmtQty = (v: Decimal.Value): string => new D(v).toDecimalPlaces(4, D.ROUND_HALF_UP).toFixed(4);
export const fmtUnitCost = (v: Decimal.Value): string => round6(v).toFixed(6);

/** Нэгж өртөг = |дүн / тоо| (6 орон); тоо 0 бол 0 */
export const unitCostOf = (amount: Decimal.Value, quantity: Decimal.Value): Decimal =>
  new D(quantity).isZero() ? new D(0) : round6(new D(amount).div(quantity).abs());

/** Орлого: дүн = round2(тоо × нэгж өртөг) */
export function receiptAmount(quantity: Decimal.Value, unitCost: Decimal.Value): Decimal {
  return round2(new D(quantity).mul(unitCost));
}

export class InsufficientStockError extends Error {
  constructor(
    public readonly available: Decimal,
    public readonly requested: Decimal,
  ) {
    super('Үлдэгдэл хүрэлцэхгүй');
  }
}

export interface IssueResult {
  amount: Decimal;
  unitCost: Decimal;
}

/**
 * Жигнэсэн дундаж зарлага: дүн = round2(тоо × (үлдэгдлийн дүн / үлдэгдлийн тоо)).
 * Бүх үлдэгдлийг гаргавал дүн = үлдэгдлийн дүн яг.
 */
export function weightedAverageIssue(balanceQty: Decimal.Value, balanceAmount: Decimal.Value, quantity: Decimal.Value): IssueResult {
  const bq = d(balanceQty);
  const q = d(quantity);
  if (q.gt(bq)) throw new InsufficientStockError(bq, q);
  const ba = d(balanceAmount);
  const amount = q.eq(bq) ? round2(ba) : round2(q.mul(ba.div(bq)));
  return { amount, unitCost: unitCostOf(amount, q) };
}

/** Одоогийн дундаж өртөг (үлдэгдэл 0 бол null) */
export function averageCost(balanceQty: Decimal.Value, balanceAmount: Decimal.Value): Decimal | null {
  const bq = d(balanceQty);
  return bq.isZero() ? null : d(balanceAmount).div(bq);
}

export interface Layer {
  id: string;
  remaining: string;
  unitCost: string;
}
export interface LayerConsumption {
  layerId: string;
  quantity: Decimal;
  unitCost: Decimal;
  amount: Decimal;
}
export interface FifoResult extends IssueResult {
  consumptions: LayerConsumption[];
}

/**
 * FIFO зарлага: `layers` хамгийн хуучнаас нь эрэмбэлэгдсэн. Давхарга бүрийн дүн = round2(хэрэглэсэн тоо × өртөг),
 * нийт = нийлбэр. Бүх үлдэгдлийг гаргах (`balance` өгөгдсөн, тоо тэнцүү) үед давхаргуудын бөөрөнхийлөлтийн
 * зөрүүг сүүлийн давхаргад шингээж, үлдэгдлийн дүн яг 0 болгоно.
 */
export function fifoIssue(
  layers: Layer[],
  quantity: Decimal.Value,
  balance?: { quantity: Decimal.Value; amount: Decimal.Value },
): FifoResult {
  const q = d(quantity);
  let need = q;
  const consumptions: LayerConsumption[] = [];
  for (const l of layers) {
    if (need.lte(0)) break;
    const rem = d(l.remaining);
    if (rem.lte(0)) continue;
    const take = Decimal.min(rem, need);
    consumptions.push({ layerId: l.id, quantity: take, unitCost: d(l.unitCost), amount: round2(take.mul(l.unitCost)) });
    need = need.minus(take);
  }
  if (need.gt(0)) throw new InsufficientStockError(q.minus(need), q);
  let amount = consumptions.reduce((a, c) => a.plus(c.amount), d(0));
  if (balance && d(balance.quantity).eq(q)) {
    const target = round2(balance.amount);
    const diff = target.minus(amount);
    if (!diff.isZero() && consumptions.length) {
      const last = consumptions[consumptions.length - 1];
      last.amount = last.amount.plus(diff);
      amount = target;
    }
  }
  return { amount, unitCost: unitCostOf(amount, q), consumptions };
}

export interface AdjustmentDiff {
  /** counted − system: + илүүдэл, − дутагдал */
  diff: Decimal;
  kind: 'surplus' | 'shortage' | 'none';
}
export function adjustmentDiff(systemQty: Decimal.Value, countedQty: Decimal.Value): AdjustmentDiff {
  const diff = d(countedQty).minus(systemQty);
  return { diff, kind: diff.gt(0) ? 'surplus' : diff.lt(0) ? 'shortage' : 'none' };
}
