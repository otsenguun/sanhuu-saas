import { RecurringFrequencyMonths, type RecurringFrequency } from '@sanhuu/shared';

/**
 * Давтагдах бичилтийн огнооны дүрэм (гэрээ: contracts/recurring-entries.ts):
 * anchor = startDate-ийн сар; давталт k: сар = anchor + k × step, өдөр = min(dayOfMonth, сарын өдрийн тоо).
 * startDate-аас өмнөх давталтыг алгасна; endDate (оруулаад) хүртэл.
 */
export type RecurrenceRule = {
  frequency: RecurringFrequency;
  dayOfMonth: number;
  startDate: string;
  endDate?: string | null;
};

const pad = (n: number) => String(n).padStart(2, '0');
const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** k-р давталтын огноо (startDate-аас өмнөх байж болно — шүүлтийг дуудагч хийнэ) */
export function occurrenceDate(rule: RecurrenceRule, k: number): string {
  const y0 = Number(rule.startDate.slice(0, 4));
  const m0 = Number(rule.startDate.slice(5, 7));
  const idx = y0 * 12 + (m0 - 1) + k * RecurringFrequencyMonths[rule.frequency];
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  const day = Math.min(rule.dayOfMonth, daysInMonth(year, month));
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Хүрээний давталтууд (огнооны өсөх дарааллаар): after-ийн САРААС хойшхи сард (нэг сард хоёр бичилт үүсэхгүй), date <= upTo, дээд тал нь limit */
export function listOccurrences(
  rule: RecurrenceRule,
  opts: { after?: string | null; upTo?: string | null; limit: number },
): string[] {
  const out: string[] = [];
  // Аюулгүйн хязгаар: 1200 давталт (100 жил сар бүр)
  for (let k = 0; k < 1200 && out.length < opts.limit; k++) {
    const d = occurrenceDate(rule, k);
    if (d < rule.startDate) continue;
    if (rule.endDate && d > rule.endDate) break;
    if (opts.upTo && d > opts.upTo) break;
    if (opts.after && d.slice(0, 7) <= opts.after.slice(0, 7)) continue;
    out.push(d);
  }
  return out;
}

/** Формын урьдчилсан харагдац: эхний n давталт */
export function previewOccurrences(rule: RecurrenceRule, n = 3): string[] {
  return listOccurrences(rule, { limit: n });
}

/** {year}, {month} (2 оронтой), {period} (YYYY-MM)-ийг давталтын огноогоор солино */
export function applyPlaceholders(text: string, occurrenceDate: string): string {
  const year = occurrenceDate.slice(0, 4);
  const month = occurrenceDate.slice(5, 7);
  return text.replaceAll('{year}', year).replaceAll('{month}', month).replaceAll('{period}', `${year}-${month}`);
}

/** "31" = сарын сүүлийн өдөр */
export const dayOfMonthLabel = (d: number): string => (d >= 31 ? 'сарын сүүлийн өдөр' : `${d}-ны өдөр`);
