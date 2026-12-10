import { RecurringFrequencyMonths, type RecurringFrequency } from '@sanhuu/shared';
import { lastDayOfMonth } from './periods';

/** Давтагдах бичилтийн давталтын дүрэм (contracts/recurring-entries.ts-ийн толгой тайлбар) */
export interface RecurrenceRule {
  frequency: RecurringFrequency;
  dayOfMonth: number;
  /** YYYY-MM-DD; anchor сар = startDate-ийн сар */
  startDate: string;
  /** YYYY-MM-DD, оруулаад; null = хязгааргүй */
  endDate: string | null;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Давталт k: сар = anchor + k × step, өдөр = min(dayOfMonth, сарын өдрийн тоо) */
export function occurrenceAt(rule: RecurrenceRule, k: number): string {
  const y0 = Number(rule.startDate.slice(0, 4));
  const m0 = Number(rule.startDate.slice(5, 7));
  const total = y0 * 12 + (m0 - 1) + k * RecurringFrequencyMonths[rule.frequency];
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(rule.dayOfMonth, lastDayOfMonth(year, month));
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Сүүлд үүссэн давталтын САРААС хойшхи сард л дараагийн давталт байна. Дүрэм (өдөр/эхлэх огноо) өөрчлөгдсөн ч
 * нэг сард хоёр дахь бичилт үүсэхгүй (жишээ: 1-р сарын 10-ны бичилт үүссэний дараа өдрийг 20 болговол дараагийнх
 * нь 1-р сарын 20 биш, 2-р сарын 20). Дүрэм өөрчлөгдөөгүй үед огноогоор харьцуулахтай ижил.
 */
const alreadyCovered = (d: string, lastGenerated: string | null) => lastGenerated !== null && d.slice(0, 7) <= lastGenerated.slice(0, 7);

/**
 * lastGenerated-ийн сараас хойшхи, toInclusive хүртэлх давталтуудыг огнооны дарааллаар, хамгийн ихдээ `max` ширхэг.
 * startDate-аас өмнөх давталтыг алгасна; endDate-ээс хойших давталт байхгүй. `lastGenerated` = null бол эхнээс нь.
 */
export function occurrences(rule: RecurrenceRule, lastGenerated: string | null, toInclusive: string, max: number): string[] {
  const out: string[] = [];
  const upper = rule.endDate && rule.endDate < toInclusive ? rule.endDate : toInclusive;
  for (let k = 0; out.length < max; k++) {
    const d = occurrenceAt(rule, k);
    if (d > upper) break;
    if (d < rule.startDate) continue;
    if (alreadyCovered(d, lastGenerated)) continue;
    out.push(d);
  }
  return out;
}

/** lastGenerated-ийн сараас хойшхи эхний давталт (endDate-аас хэтэрвэл null) */
export function nextOccurrence(rule: RecurrenceRule, lastGenerated: string | null): string | null {
  for (let k = 0; ; k++) {
    const d = occurrenceAt(rule, k);
    if (rule.endDate && d > rule.endDate) return null;
    if (d < rule.startDate) continue;
    if (alreadyCovered(d, lastGenerated)) continue;
    return d;
  }
}

/** {year}, {month} (2 оронтой), {period} (YYYY-MM)-ийг давталтын огноогоор солино */
export function substitutePlaceholders(text: string, occurrenceDate: string): string {
  const year = occurrenceDate.slice(0, 4);
  const month = occurrenceDate.slice(5, 7);
  return text.replaceAll('{year}', year).replaceAll('{month}', month).replaceAll('{period}', `${year}-${month}`);
}
