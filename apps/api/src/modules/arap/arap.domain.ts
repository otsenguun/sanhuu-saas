import type { AgingBucketTotals, OpenItemDocument, PartnerLedger } from '@sanhuu/shared';
import Decimal from 'decimal.js';

/** Тулгалт хийх/харах эрх. Унших — компанийн бүх гишүүн. */
export const ARAP_WRITE_ROLES = ['owner', 'chief_accountant', 'accountant'] as const;

/** Мөрийн үлдэгдэл = дүн − тулгагдсан (2 орон) */
export function remainingOf(amount: Decimal.Value, settled: Decimal.Value): string {
  return new Decimal(amount).minus(settled).toFixed(2);
}

const DAY_MS = 86_400_000;
const toUtc = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** asOf − dueDate хоногоор (эерэг = хугацаа хэтэрсэн) */
export function daysPastDue(dueDate: string, asOf: string): number {
  return Math.round((toUtc(asOf) - toUtc(dueDate)) / DAY_MS);
}

export type AgingKey = keyof AgingBucketTotals;

/** Хугацаа хэтэрсэн хоногоор насжилтын сав: ≤ 0 current, 1–30, 31–60, 61–90, > 90 */
export function agingBucket(days: number): AgingKey {
  if (days <= 0) return 'current';
  if (days <= 30) return 'd1_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'over90';
}

/** Нэмэгдүүлэх чиглэл: receivable → debit, payable → credit */
export const increaseDirection = (side: PartnerLedger): 'debit' | 'credit' => (side === 'receivable' ? 'debit' : 'credit');

/** Өнөөдрийн огноо (Улаанбаатарын цагаар) */
export function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date());
}

/** Эх баримтын төрлийг бичилтийн эх үүсвэрээр (нэхэмжлэх/мөнгөн баримт олдоогүй үед) */
export function documentFromSource(source: string): OpenItemDocument['type'] {
  switch (source) {
    case 'inventory':
      return 'inventory';
    case 'fixed_assets':
      return 'fixed_asset';
    case 'payroll':
      return 'payroll';
    default:
      return 'other';
  }
}
