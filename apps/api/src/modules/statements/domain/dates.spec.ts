import { addDays, fiscalYearStart, previousFiscalYearEnd, previousPeriod } from './dates';

describe('statement dates', () => {
  it('addDays crosses month, year and leap-day boundaries', () => {
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('fiscal year start / previous fiscal-year end for calendar and July fiscal years', () => {
    expect(fiscalYearStart('2026-06-30', 1)).toBe('2026-01-01');
    expect(previousFiscalYearEnd('2026-06-30', 1)).toBe('2025-12-31');
    expect(previousFiscalYearEnd('2026-12-31', 1)).toBe('2025-12-31');
    expect(previousFiscalYearEnd('2026-01-01', 1)).toBe('2025-12-31');
    expect(fiscalYearStart('2026-09-30', 7)).toBe('2026-07-01');
    expect(previousFiscalYearEnd('2026-09-30', 7)).toBe('2026-06-30');
    expect(previousFiscalYearEnd('2027-03-31', 7)).toBe('2026-06-30');
    expect(previousFiscalYearEnd('2026-06-30', 7)).toBe('2025-06-30');
  });

  it('previous period of whole months has the same number of months', () => {
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(previousPeriod('2026-01-01', '2026-03-31')).toEqual({ from: '2025-10-01', to: '2025-12-31' });
    expect(previousPeriod('2026-01-01', '2026-12-31')).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(previousPeriod('2028-03-01', '2028-03-31')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(previousPeriod('2026-07-01', '2027-06-30')).toEqual({ from: '2025-07-01', to: '2026-06-30' });
  });

  it('previous period of an arbitrary range has the same number of days', () => {
    expect(previousPeriod('2026-02-10', '2026-02-19')).toEqual({ from: '2026-01-31', to: '2026-02-09' });
    expect(previousPeriod('2026-03-15', '2026-03-15')).toEqual({ from: '2026-03-14', to: '2026-03-14' });
    expect(previousPeriod('2026-01-01', '2026-01-15')).toEqual({ from: '2025-12-17', to: '2025-12-31' });
  });
});
