import Decimal from 'decimal.js';

/** Тоо хэмжээ: 4 оронтой тогтмол мөр */
export const fmtQty = (v: Decimal.Value | null | undefined): string => new Decimal(v ?? 0).toFixed(4);
/** Мөнгөн дүн: 2 оронтой тогтмол мөр */
export const fmtMoney = (v: Decimal.Value | null | undefined): string => new Decimal(v ?? 0).toFixed(2, Decimal.ROUND_HALF_UP);

/** Дундаж өртөг = дүн / тоо (6 орон, half-up); тоо 0 бол null */
export function averageCost(amount: Decimal.Value, quantity: Decimal.Value): string | null {
  const q = new Decimal(quantity);
  if (q.isZero()) return null;
  return new Decimal(amount).div(q).toFixed(6, Decimal.ROUND_HALF_UP);
}

export interface SignedMovement {
  quantity: string;
  amount: string;
}

/** Хөдөлгөөнүүдийн (seq дарааллаар) үлдэгдлийг нээлтийн үлдэгдлээс эхлэн хуримтлуулна */
export function runningBalances(
  opening: { quantity: string; amount: string },
  moves: SignedMovement[],
): { balanceQuantity: string; balanceAmount: string }[] {
  let q = new Decimal(opening.quantity);
  let a = new Decimal(opening.amount);
  return moves.map((m) => {
    q = q.plus(m.quantity);
    a = a.plus(m.amount);
    return { balanceQuantity: q.toFixed(4), balanceAmount: a.toFixed(2) };
  });
}

/** Хөдөлгөөний тэмдэгтэй тоог орлого / зарлага (абсолют) болгон салгана */
export function splitInOut(quantity: string): { inQuantity: string | null; outQuantity: string | null } {
  const q = new Decimal(quantity);
  if (q.isPositive() && !q.isZero()) return { inQuantity: q.toFixed(4), outQuantity: null };
  if (q.isNegative()) return { inQuantity: null, outQuantity: q.abs().toFixed(4) };
  return { inQuantity: null, outQuantity: null };
}
