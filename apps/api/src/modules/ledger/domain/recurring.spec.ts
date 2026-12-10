import { nextOccurrence, occurrences, type RecurrenceRule, substitutePlaceholders } from './recurring';

const rule = (r: Partial<RecurrenceRule> & Pick<RecurrenceRule, 'frequency' | 'dayOfMonth' | 'startDate'>): RecurrenceRule => ({
  endDate: null,
  ...r,
});

describe('occurrences', () => {
  it('day 31 monthly clamps to month end (Feb 28 / 29)', () => {
    const r = rule({ frequency: 'monthly', dayOfMonth: 31, startDate: '2027-01-01' });
    expect(occurrences(r, null, '2027-04-30', 10)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    const leap = rule({ frequency: 'monthly', dayOfMonth: 31, startDate: '2028-01-15' });
    expect(occurrences(leap, null, '2028-03-01', 10)).toEqual(['2028-01-31', '2028-02-29']);
  });

  it('quarterly steps 3 months from the anchor month', () => {
    const r = rule({ frequency: 'quarterly', dayOfMonth: 15, startDate: '2026-02-01' });
    expect(occurrences(r, null, '2027-03-01', 10)).toEqual(['2026-02-15', '2026-05-15', '2026-08-15', '2026-11-15', '2027-02-15']);
  });

  it('yearly steps 12 months, Feb 29 clamps in non-leap years', () => {
    const r = rule({ frequency: 'yearly', dayOfMonth: 29, startDate: '2027-02-01' });
    expect(occurrences(r, null, '2030-12-31', 10)).toEqual(['2027-02-28', '2028-02-29', '2029-02-28', '2030-02-28']);
  });

  it('skips the first month occurrence when dayOfMonth < start day', () => {
    const r = rule({ frequency: 'monthly', dayOfMonth: 5, startDate: '2026-03-20' });
    expect(occurrences(r, null, '2026-05-31', 10)).toEqual(['2026-04-05', '2026-05-05']);
    expect(nextOccurrence(r, null)).toBe('2026-04-05');
  });

  it('keeps first month occurrence when dayOfMonth >= start day', () => {
    const r = rule({ frequency: 'monthly', dayOfMonth: 20, startDate: '2026-03-20' });
    expect(occurrences(r, null, '2026-04-30', 10)).toEqual(['2026-03-20', '2026-04-20']);
  });

  it('endDate is inclusive', () => {
    const r = rule({ frequency: 'monthly', dayOfMonth: 10, startDate: '2026-01-01', endDate: '2026-03-10' });
    expect(occurrences(r, null, '2027-01-01', 10)).toEqual(['2026-01-10', '2026-02-10', '2026-03-10']);
    expect(nextOccurrence(r, '2026-03-10')).toBeNull();
    const r2 = { ...r, endDate: '2026-03-09' };
    expect(occurrences(r2, null, '2027-01-01', 10)).toEqual(['2026-01-10', '2026-02-10']);
  });

  it('toInclusive is inclusive, fromExclusive is exclusive', () => {
    const r = rule({ frequency: 'monthly', dayOfMonth: 10, startDate: '2026-01-01' });
    expect(occurrences(r, '2026-01-10', '2026-03-10', 10)).toEqual(['2026-02-10', '2026-03-10']);
    expect(nextOccurrence(r, '2026-01-10')).toBe('2026-02-10');
  });

  it('caps at max', () => {
    const r = rule({ frequency: 'monthly', dayOfMonth: 1, startDate: '2020-01-01' });
    const out = occurrences(r, null, '2030-01-01', 36);
    expect(out).toHaveLength(36);
    expect(out[35]).toBe('2022-12-01');
  });

  it('returns empty when to is before first occurrence', () => {
    const r = rule({ frequency: 'monthly', dayOfMonth: 10, startDate: '2026-05-01' });
    expect(occurrences(r, null, '2026-05-09', 10)).toEqual([]);
  });
});

describe('substitutePlaceholders', () => {
  it('replaces year, month, period (all occurrences)', () => {
    expect(substitutePlaceholders('Түрээс {period} / {year}-{month} {month}', '2027-03-31')).toBe('Түрээс 2027-03 / 2027-03 03');
  });
  it('leaves other text untouched', () => {
    expect(substitutePlaceholders('{foo}', '2027-03-31')).toBe('{foo}');
  });
});

describe('one occurrence per month after a rule change', () => {
  const r: RecurrenceRule = { frequency: 'monthly', dayOfMonth: 20, startDate: '2027-01-01', endDate: null };
  it('skips the rest of the last generated month', () => {
    // 1-р сарын 10 үүссэн; өдрийг 20 болгосон → 1-р сарын 20 биш, 2-р сарын 20
    expect(nextOccurrence(r, '2027-01-10')).toBe('2027-02-20');
    expect(occurrences(r, '2027-01-10', '2027-03-31', 10)).toEqual(['2027-02-20', '2027-03-20']);
  });
});
