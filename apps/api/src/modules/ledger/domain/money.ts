import Decimal from 'decimal.js';
import type { NormalBalance } from '@sanhuu/shared';

/**
 * Мөнгөн дүнгийн цэвэр (pure) логик. JS number хэзээ ч ашиглахгүй — зөвхөн decimal.js / string.
 */

export const ZERO = new Decimal(0);

export const dec = (v: Decimal.Value | null | undefined): Decimal => new Decimal(v ?? 0);

export const fmt = (v: Decimal): string => v.toFixed(2);

export interface LineAmounts {
  debit: string;
  credit: string;
}

export interface BalanceCheck {
  ok: boolean;
  totalDebit: string;
  totalCredit: string;
  /** Монгол хэлээр алдааны тайлбар (ok=false үед) */
  errors: string[];
}

/**
 * Бичилтийн мөрүүдийг давхар бичилтийн дүрмээр шалгана:
 * ≥2 мөр, мөр бүр яг нэг талдаа эерэг дүнтэй (сөрөг дүн хориотой), нийт Дт = нийт Кт > 0,
 * дүн 2 оронгоос илүү бутархайгүй.
 */
export function checkBalance(lines: LineAmounts[]): BalanceCheck {
  const errors: string[] = [];
  let totalDebit = ZERO;
  let totalCredit = ZERO;

  if (lines.length < 2) errors.push('Бичилт хамгийн багадаа 2 мөртэй байна');

  lines.forEach((l, i) => {
    let d: Decimal;
    let c: Decimal;
    try {
      d = dec(l.debit);
      c = dec(l.credit);
    } catch {
      errors.push(`${i + 1}-р мөр: мөнгөн дүн буруу`);
      return;
    }
    if (d.isNeg() || c.isNeg()) errors.push(`${i + 1}-р мөр: сөрөг дүн оруулах боломжгүй`);
    if (d.isZero() === c.isZero()) errors.push(`${i + 1}-р мөр: зөвхөн дебит эсвэл кредит дүнтэй байна`);
    if (d.decimalPlaces() > 2 || c.decimalPlaces() > 2) errors.push(`${i + 1}-р мөр: дүн 2 орноос илүү бутархайтай`);
    totalDebit = totalDebit.plus(d);
    totalCredit = totalCredit.plus(c);
  });

  if (!totalDebit.eq(totalCredit)) {
    errors.push(`Дебит (${fmt(totalDebit)}), кредитийн (${fmt(totalCredit)}) нийлбэр тэнцэхгүй байна`);
  } else if (!totalDebit.gt(0)) {
    errors.push('Бичилтийн дүн тэгээс их байна');
  }

  return { ok: errors.length === 0, totalDebit: fmt(totalDebit), totalCredit: fmt(totalCredit), errors };
}

/** Цэвэр үлдэгдлийг байгалийн талд нь гаргана: Дт илүү бол debit, үгүй бол credit (сөрөг утга гарахгүй). */
export function netToSides(debit: Decimal.Value, credit: Decimal.Value): { debit: string; credit: string } {
  const net = dec(debit).minus(dec(credit));
  return net.gt(0) ? { debit: fmt(net), credit: fmt(ZERO) } : { debit: fmt(ZERO), credit: fmt(net.neg()) };
}

/** Дансны хэвийн үлдэгдлийн чиглэлээр тооцсон үлдэгдэл (сөрөг байж болно). */
export function signedBalance(normal: NormalBalance, debit: Decimal.Value, credit: Decimal.Value): Decimal {
  const d = dec(debit);
  const c = dec(credit);
  return normal === 'debit' ? d.minus(c) : c.minus(d);
}

/** Мөрийн Дт/Кт-ийг солих (сторно бичилтэд) */
export function swapSides<T extends LineAmounts>(line: T): T {
  return { ...line, debit: line.credit, credit: line.debit };
}
