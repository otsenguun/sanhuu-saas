import { addMonths, daysUntil, extendPeriod, formatInvoiceNumber, ubYear } from './period';

/** Улаанбаатарын цагаар (UTC+8) огноо үүсгэнэ */
const ub = (local: string) => new Date(`${local}+08:00`);

describe('addMonths (Ulaanbaatar calendar)', () => {
  it('adds one month keeping the time of day', () => {
    expect(addMonths(ub('2026-03-15T10:30:00'), 1)).toEqual(ub('2026-04-15T10:30:00'));
  });

  it('clamps to the last day of shorter months', () => {
    expect(addMonths(ub('2026-01-31T09:00:00'), 1)).toEqual(ub('2026-02-28T09:00:00'));
    expect(addMonths(ub('2028-01-31T09:00:00'), 1)).toEqual(ub('2028-02-29T09:00:00'));
    expect(addMonths(ub('2026-03-31T09:00:00'), 1)).toEqual(ub('2026-04-30T09:00:00'));
  });

  it('crosses year boundaries and handles 12 months (leap day → Feb 28)', () => {
    expect(addMonths(ub('2026-12-20T00:00:00'), 1)).toEqual(ub('2027-01-20T00:00:00'));
    expect(addMonths(ub('2028-02-29T12:00:00'), 12)).toEqual(ub('2029-02-28T12:00:00'));
  });

  it('uses the Ulaanbaatar date, not the UTC date, near midnight', () => {
    // 2026-01-31 02:00 UB = 2026-01-30 18:00 UTC; UB-ийн 1/31 → 2/28
    expect(addMonths(ub('2026-01-31T02:00:00'), 1)).toEqual(ub('2026-02-28T02:00:00'));
  });
});

describe('extendPeriod', () => {
  const now = ub('2026-11-29T12:00:00');

  it('monthly from now when there is no current period', () => {
    expect(extendPeriod(null, now, 'monthly')).toEqual({ start: now, end: ub('2026-12-29T12:00:00') });
  });

  it('yearly from now when the current period already ended (grace/read_only)', () => {
    const ended = ub('2026-11-01T00:00:00');
    expect(extendPeriod(ended, now, 'yearly')).toEqual({ start: now, end: ub('2027-11-29T12:00:00') });
  });

  it('stacks on top of the remaining period when renewing early', () => {
    const end = ub('2026-12-10T08:00:00');
    expect(extendPeriod(end, now, 'monthly')).toEqual({ start: end, end: ub('2027-01-10T08:00:00') });
    expect(extendPeriod(end, now, 'yearly')).toEqual({ start: end, end: ub('2027-12-10T08:00:00') });
  });

  it('treats an end exactly at now as ended', () => {
    expect(extendPeriod(now, now, 'monthly').start).toEqual(now);
  });
});

describe('daysUntil / invoice numbers', () => {
  const now = ub('2026-11-29T12:00:00');
  it('rounds partial days up and never goes negative', () => {
    expect(daysUntil(ub('2026-11-29T13:00:00'), now)).toBe(1);
    expect(daysUntil(ub('2026-12-29T12:00:00'), now)).toBe(30);
    expect(daysUntil(ub('2026-11-28T12:00:00'), now)).toBe(0);
    expect(daysUntil(null, now)).toBe(0);
  });

  it('formats ТН-YYYY-NNNNNN using the Ulaanbaatar year', () => {
    expect(formatInvoiceNumber(2026, 1)).toBe('ТН-2026-000001');
    expect(formatInvoiceNumber(2027, 123456)).toBe('ТН-2027-123456');
    expect(ubYear(new Date('2026-12-31T17:00:00Z'))).toBe(2027);
    expect(ubYear(new Date('2026-12-31T15:00:00Z'))).toBe(2026);
  });
});
