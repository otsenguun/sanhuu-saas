export interface PeriodSpec {
  year: number;
  month: number;
  startDate: string;
  endDate: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function lastDayOfMonth(year: number, month: number): number {
  // Date.UTC(year, month, 0) = тухайн сарын сүүлийн өдөр (month нь 1-12)
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Тайлант жилийн 12 сарын үе. startMonth ≠ 1 бол дараа оны сар руу шилжинэ;
 * `year` нь тухайн сарын календарийн он.
 */
export function buildFiscalYearPeriods(startYear: number, startMonth: number): PeriodSpec[] {
  if (!Number.isInteger(startYear) || startYear < 1000 || startYear > 9999) {
    throw new Error(`Invalid startYear: ${startYear}`);
  }
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new Error(`Invalid fiscalYearStartMonth: ${startMonth}`);
  }
  return Array.from({ length: 12 }, (_, i) => {
    const idx = startMonth - 1 + i;
    const year = startYear + Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    return {
      year,
      month,
      startDate: `${year}-${pad2(month)}-01`,
      endDate: `${year}-${pad2(month)}-${pad2(lastDayOfMonth(year, month))}`,
    };
  });
}

/** "YYYY-MM-DD" бодит огноо мөн эсэх (2026-02-30 гэх мэтийг татгалзана) */
export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDayOfMonth(y, m);
}
