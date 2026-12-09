import { fiscalYearStart, periodWindows, trendMonths } from './dashboard.domain';

describe('dashboard domain', () => {
  it('fiscalYearStart', () => {
    expect(fiscalYearStart('2026-12-10', 1)).toBe('2026-01-01');
    expect(fiscalYearStart('2026-03-10', 4)).toBe('2025-04-01');
    expect(fiscalYearStart('2026-04-01', 4)).toBe('2026-04-01');
  });
  it('periodWindows', () => {
    const w = periodWindows('2026-01-15', 1);
    expect(w.month).toEqual({ from: '2026-01-01', to: '2026-01-15' });
    expect(w.prevMonth).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(w.ytd).toEqual({ from: '2026-01-01', to: '2026-01-15' });
    expect(periodWindows('2026-03-31', 1).prevMonth.to).toBe('2026-02-28');
  });
  it('trendMonths', () => {
    const t = trendMonths('2026-02-10');
    expect(t).toHaveLength(12);
    expect(t[0]).toBe('2025-03');
    expect(t[11]).toBe('2026-02');
  });
});
