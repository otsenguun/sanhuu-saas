import { formatEntryNumber, yearOfDate } from './numbering';

describe('formatEntryNumber', () => {
  it('formats ЖБ-{year}-{6 digits}', () => {
    expect(formatEntryNumber(2026, 1)).toBe('ЖБ-2026-000001');
    expect(formatEntryNumber(2026, 123)).toBe('ЖБ-2026-000123');
    expect(formatEntryNumber(2027, 999999)).toBe('ЖБ-2027-999999');
  });

  it('sorts lexicographically in numeric order within a year', () => {
    const nums = [10, 2, 1, 100, 99].map((n) => formatEntryNumber(2026, n));
    expect([...nums].sort()).toEqual([1, 2, 10, 99, 100].map((n) => formatEntryNumber(2026, n)));
  });

  it('rejects invalid input', () => {
    expect(() => formatEntryNumber(2026, 0)).toThrow();
    expect(() => formatEntryNumber(2026, 1.5)).toThrow();
    expect(() => formatEntryNumber(26, 1)).toThrow();
  });

  it('takes the calendar year of the entry date', () => {
    expect(yearOfDate('2027-01-15')).toBe(2027);
  });
});
