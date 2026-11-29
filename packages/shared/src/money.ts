import Decimal from 'decimal.js';

/**
 * Мөнгөн дүн JSON-д үргэлж string хэлбэрээр явна: "1234.50".
 * JS number (float) ашиглахыг хориглоно. Бүх тооцоог энд байгаа helper-ээр хийнэ.
 */
export type Money = string;

export const MONEY_REGEX = /^-?\d{1,17}(\.\d{1,2})?$/;

export const money = (v: Decimal.Value): Decimal => new Decimal(v);
export const toMoney = (v: Decimal.Value): Money => new Decimal(v).toFixed(2);
export const sumMoney = (values: Decimal.Value[]): Money =>
  values.reduce<Decimal>((acc, v) => acc.plus(v || 0), new Decimal(0)).toFixed(2);
export const isZero = (v: Decimal.Value): boolean => new Decimal(v || 0).isZero();

/** 1234567.5 -> "1,234,567.50" */
export const formatMoney = (v: Decimal.Value): string => {
  const [int, frac] = new Decimal(v || 0).toFixed(2).split('.');
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
};
