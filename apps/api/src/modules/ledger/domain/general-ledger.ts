import type { NormalBalance } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { fmt, signedBalance } from './money';

export interface GlMovement {
  debit: string;
  credit: string;
}

/**
 * Ерөнхий дэвтрийн гүйлгээ бүрийн дараах үлдэгдэл — дансны хэвийн үлдэгдлийн чиглэлээр
 * (debit данс: + Дт − Кт; credit данс: + Кт − Дт). Эхний үлдэгдлээс эхэлнэ.
 */
export function withRunningBalance<T extends GlMovement>(
  normal: NormalBalance,
  opening: Decimal.Value,
  lines: T[],
): { lines: (T & { balance: string })[]; closingBalance: string } {
  let balance = new Decimal(opening);
  const out = lines.map((l) => {
    balance = balance.plus(signedBalance(normal, l.debit, l.credit));
    return { ...l, debit: fmt(new Decimal(l.debit)), credit: fmt(new Decimal(l.credit)), balance: fmt(balance) };
  });
  return { lines: out, closingBalance: fmt(balance) };
}
