import type { BillingPeriod } from '@sanhuu/shared';

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Улаанбаатарын цаг: UTC+8, зуны цаггүй (2017-оос). Сарын хил, нэхэмжлэхийн оныг үүгээр тооцно. */
export const UB_OFFSET_MS = 8 * 60 * 60 * 1000;

export const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);

/**
 * Улаанбаатарын календарийн сараар нэмнэ; сарын сүүлийн өдрөөс хэтэрвэл сүүлийн өдөрт тулгана
 * (1/31 + 1 сар = 2/28 эсвэл 2/29; 2/29 + 12 сар = дараа жилийн 2/28). Цаг, минут хэвээр.
 */
export function addMonths(date: Date, months: number): Date {
  const local = new Date(date.getTime() + UB_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const target = Date.UTC(
    y,
    m,
    Math.min(local.getUTCDate(), lastDay),
    local.getUTCHours(),
    local.getUTCMinutes(),
    local.getUTCSeconds(),
    local.getUTCMilliseconds(),
  );
  return new Date(target - UB_OFFSET_MS);
}

export const periodMonths = (period: BillingPeriod): number => (period === 'yearly' ? 12 : 1);

/**
 * Төлбөр төлөгдөхөд шинэ хугацааны төгсгөл: max(одоо, currentPeriodEnd)-ээс 1 сар / 1 жил.
 * Хугацаа дуусахаас өмнө сунгавал үлдсэн хоног хуримтлагдана; дууссан (grace/read_only) бол одооноос эхэлнэ.
 */
export function extendPeriod(
  currentPeriodEnd: Date | null,
  now: Date,
  period: BillingPeriod,
): { start: Date; end: Date } {
  const start = currentPeriodEnd && currentPeriodEnd.getTime() > now.getTime() ? currentPeriodEnd : now;
  return { start, end: addMonths(start, periodMonths(period)) };
}

/** Үлдсэн бүтэн бус хоногийг дээш тоймлоно (0-оос бага болохгүй) */
export function daysUntil(end: Date | null, now: Date): number {
  if (!end) return 0;
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
}

/** Улаанбаатарын цагаар он (нэхэмжлэхийн дугаарт) */
export const ubYear = (date: Date): number => new Date(date.getTime() + UB_OFFSET_MS).getUTCFullYear();

/** "ТН-2026-000001" */
export const formatInvoiceNumber = (year: number, seq: number): string =>
  `ТН-${year}-${String(seq).padStart(6, '0')}`;
