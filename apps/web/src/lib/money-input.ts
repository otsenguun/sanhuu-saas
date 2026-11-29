import Decimal from 'decimal.js';
import { formatMoney } from '@sanhuu/shared';

/**
 * Хэрэглэгчийн бичиж буй мөнгөн дүнг цэвэрлэнэ: зай, мянгатын таслалыг хасна.
 * Зөвшөөрөгдөх: 15 хүртэл бүхэл орон, 2 хүртэл аравтын орон. Буруу бол null буцаана.
 * Float ашиглахгүй — үр дүн нь string.
 */
export function sanitizeMoneyInput(raw: string): string | null {
  const s = raw.replace(/[\s,]/g, '');
  if (s === '') return '';
  if (!/^\d{0,15}(\.\d{0,2})?$/.test(s)) return null;
  return s;
}

/** "" | "12" | "12." | ".5" -> Decimal (хоосон бол 0) */
export function parseMoneyInput(raw: string | null | undefined): Decimal {
  const s = (raw ?? '').replace(/[\s,]/g, '');
  if (s === '' || s === '.') return new Decimal(0);
  try {
    const d = new Decimal(s);
    return d.isFinite() ? d : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

/** Blur хийхэд: "1234.5" -> "1234.50", 0 бол хоосон */
export function normalizeMoneyInput(raw: string): string {
  const d = parseMoneyInput(raw);
  return d.isZero() ? '' : d.toFixed(2);
}

/** Харуулах: хоосон бол хоосон, бусад үед "1,234.50" */
export function displayMoneyInput(raw: string): string {
  const d = parseMoneyInput(raw);
  return d.isZero() ? '' : formatMoney(d);
}
