export { today } from '../arap/arap.domain';

const pad = (n: number) => String(n).padStart(2, '0');

/** Огнооны YYYY-MM-DD → [жил, сар] */
export function ym(date: string): { year: number; month: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

/** Сарын эхний өдөр (YYYY-MM-01) */
export function monthStart(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month - 1, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
}

/** Сарын сүүлийн өдөр */
export function monthEnd(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month, 0));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** date-ээс өмнөх (эсвэл тэр) хамгийн сүүлийн санхүүгийн жилийн эхний өдөр */
export function fiscalYearStart(date: string, fiscalYearStartMonth: number): string {
  const { year, month } = ym(date);
  return monthStart(month >= fiscalYearStartMonth ? year : year - 1, fiscalYearStartMonth);
}

export interface Windows {
  month: { from: string; to: string };
  prevMonth: { from: string; to: string };
  ytd: { from: string; to: string };
}

export function periodWindows(date: string, fiscalYearStartMonth: number): Windows {
  const { year, month } = ym(date);
  const prev = new Date(Date.UTC(year, month - 2, 1));
  const py = prev.getUTCFullYear();
  const pm = prev.getUTCMonth() + 1;
  return {
    month: { from: monthStart(year, month), to: date },
    prevMonth: { from: monthStart(py, pm), to: monthEnd(py, pm) },
    ytd: { from: fiscalYearStart(date, fiscalYearStartMonth), to: date },
  };
}

/** date-ийн сарыг оруулаад сүүлийн n сар (YYYY-MM), хуучнаас шинэ рүү */
export function trendMonths(date: string, n = 12): string[] {
  const { year, month } = ym(date);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  }
  return out;
}
