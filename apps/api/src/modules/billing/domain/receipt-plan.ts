import type { BillingPeriod } from '@sanhuu/shared';
import Decimal from 'decimal.js';

export const MAX_RECEIPT_ATTEMPTS = 8;
export const RECEIPT_LEASE_MS = 5 * 60 * 1000;
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;

/** НӨАТ-тай дүнгээс НӨАТ = дүн × 10/110, 2 оронд half-up */
export function vatOf(total: string): string {
  return new Decimal(total).mul(10).div(110).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Нэг мөрийн тайлбар + НӨАТ-ын задаргаа (operator НӨАТ төлөгч эсэхээс хамаарна) */
export function buildSubscriptionLine(opts: { planName: string; period: BillingPeriod; amount: string; vatPayer: boolean }) {
  const amount = new Decimal(opts.amount).toFixed(2);
  return {
    description: `Санхүү SaaS — ${opts.planName} (${opts.period === 'yearly' ? '1 жил' : '1 сар'})`,
    quantity: '1',
    vatTreatment: opts.vatPayer ? 'standard' : 'none',
    totalAmount: amount,
    vatAmount: opts.vatPayer ? vatOf(amount) : '0.00',
  };
}

/** Дахин оролдлогын саатал: 2^attempts минут, дээд тал нь 6 цаг */
export function receiptBackoffMs(attempts: number): number {
  return Math.min(Math.pow(2, Math.max(attempts, 0)) * 60_000, MAX_BACKOFF_MS);
}
