const pad = (n: number) => String(n).padStart(2, '0');

/** Локал цагийн бүсээр YYYY-MM-DD */
export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const today = (): string => toIsoDate(new Date());
export const currentYear = (): number => new Date().getFullYear();

export const startOfYear = (iso: string = today()): string => `${iso.slice(0, 4)}-01-01`;
export const endOfYear = (iso: string = today()): string => `${iso.slice(0, 4)}-12-31`;
export const startOfMonth = (iso: string = today()): string => `${iso.slice(0, 7)}-01`;

export function endOfMonth(year: number, month: number): string {
  const last = new Date(year, month, 0).getDate();
  return `${year}-${pad(month)}-${pad(last)}`;
}

export function endOfMonthIso(iso: string = today()): string {
  return endOfMonth(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)));
}

export function isValidIsoDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** 2026-01-05 -> 2026.01.05 */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10).replaceAll('-', '.');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${formatDate(toIsoDate(d))} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MONTH_NAMES = [
  'Нэгдүгээр сар',
  'Хоёрдугаар сар',
  'Гуравдугаар сар',
  'Дөрөвдүгээр сар',
  'Тавдугаар сар',
  'Зургаадугаар сар',
  'Долоодугаар сар',
  'Наймдугаар сар',
  'Есдүгээр сар',
  'Аравдугаар сар',
  'Арван нэгдүгээр сар',
  'Арван хоёрдугаар сар',
] as const;

export const monthName = (month: number): string => MONTH_NAMES[month - 1] ?? `${month}-р сар`;
