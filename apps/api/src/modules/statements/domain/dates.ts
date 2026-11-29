import { lastDayOfMonth } from '../../ledger/domain/periods';

/** "YYYY-MM-DD" огноон дээр өдөр нэмнэ (UTC, цагийн бүсгүй) */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** `date`-ийг агуулах тайлант жилийн эхний өдөр (fiscalYearStartMonth: 1-12) */
export function fiscalYearStart(date: string, startMonth: number): string {
  const [y, m] = date.split('-').map(Number);
  const year = m >= startMonth ? y : y - 1;
  return `${year}-${pad2(startMonth)}-01`;
}

/** СБТ-ийн харьцуулах багана: өмнөх тайлант жилийн эцсийн өдөр */
export function previousFiscalYearEnd(date: string, startMonth: number): string {
  return addDays(fiscalYearStart(date, startMonth), -1);
}

function daysBetween(from: string, to: string): number {
  const t = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((t(to) - t(from)) / 86_400_000);
}

const isMonthStart = (s: string) => s.endsWith('-01');
const isMonthEnd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return d === lastDayOfMonth(y, m);
};

/**
 * ОДТ-ийн харьцуулах хугацаа: [from, to]-ийн яг өмнөх, ижил урттай хугацаа.
 *  - from нь сарын 1, to нь сарын сүүлийн өдөр (бүтэн N сар) бол → өмнөх N бүтэн сар;
 *  - эс бөгөөс → өмнөх ижил тооны өдөр.
 */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  if (isMonthStart(from) && isMonthEnd(to)) {
    const [fy, fm] = from.split('-').map(Number);
    const [ty, tm] = to.split('-').map(Number);
    const months = (ty - fy) * 12 + (tm - fm) + 1;
    const startIdx = fy * 12 + (fm - 1) - months;
    const py = Math.floor(startIdx / 12);
    const pm = (startIdx % 12) + 1;
    const prevTo = addDays(from, -1);
    return { from: `${py}-${pad2(pm)}-01`, to: prevTo };
  }
  const length = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  return { from: addDays(prevTo, -(length - 1)), to: prevTo };
}
