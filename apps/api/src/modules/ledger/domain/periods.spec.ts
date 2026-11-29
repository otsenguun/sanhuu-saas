import { buildFiscalYearPeriods, isValidIsoDate, lastDayOfMonth } from './periods';

describe('buildFiscalYearPeriods', () => {
  it('builds Jan–Dec for a calendar fiscal year', () => {
    const p = buildFiscalYearPeriods(2026, 1);
    expect(p).toHaveLength(12);
    expect(p[0]).toEqual({ year: 2026, month: 1, startDate: '2026-01-01', endDate: '2026-01-31' });
    expect(p[1].endDate).toBe('2026-02-28');
    expect(p[11]).toEqual({ year: 2026, month: 12, startDate: '2026-12-01', endDate: '2026-12-31' });
  });

  it('crosses into the next calendar year when start month ≠ 1', () => {
    const p = buildFiscalYearPeriods(2026, 7);
    expect(p.map((x) => `${x.year}-${x.month}`)).toEqual([
      '2026-7', '2026-8', '2026-9', '2026-10', '2026-11', '2026-12',
      '2027-1', '2027-2', '2027-3', '2027-4', '2027-5', '2027-6',
    ]);
    expect(p[6].startDate).toBe('2027-01-01');
    expect(p[11].endDate).toBe('2027-06-30');
  });

  it('periods are contiguous with no gaps or overlaps', () => {
    const p = buildFiscalYearPeriods(2027, 11);
    for (let i = 1; i < p.length; i++) {
      const prevEnd = new Date(`${p[i - 1].endDate}T00:00:00Z`).getTime();
      const start = new Date(`${p[i].startDate}T00:00:00Z`).getTime();
      expect(start - prevEnd).toBe(24 * 3600 * 1000);
    }
  });

  it('handles leap years', () => {
    expect(lastDayOfMonth(2028, 2)).toBe(29);
    expect(lastDayOfMonth(2100, 2)).toBe(28);
  });

  it('rejects invalid months', () => {
    expect(() => buildFiscalYearPeriods(2026, 0)).toThrow();
    expect(() => buildFiscalYearPeriods(2026, 13)).toThrow();
  });
});

describe('isValidIsoDate', () => {
  it('validates real calendar dates', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-1-01')).toBe(false);
  });
});
