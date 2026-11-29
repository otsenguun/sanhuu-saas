/** Батлагдсан журналын бичилтийн дугаар: "ЖБ-2026-000001" (компани × он тутамд завсаргүй). */
export const ENTRY_NUMBER_PREFIX = 'ЖБ';

export function formatEntryNumber(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new Error(`Invalid year: ${year}`);
  if (!Number.isInteger(seq) || seq < 1) throw new Error(`Invalid sequence: ${seq}`);
  return `${ENTRY_NUMBER_PREFIX}-${year}-${String(seq).padStart(6, '0')}`;
}

/** Огнооны ("YYYY-MM-DD") он — дугаарлалтын жил нь бичилтийн огнооны календарийн он. */
export function yearOfDate(isoDate: string): number {
  return Number(isoDate.slice(0, 4));
}
