import { describe, expect, it } from 'vitest';
import { applyPlaceholders, dayOfMonthLabel, listOccurrences, occurrenceDate, previewOccurrences } from './recurring';

describe('recurring occurrence rule', () => {
  it('31-ны өдөр: 1-р сарын 31 -> 2-р сарын 28/29', () => {
    const r = { frequency: 'monthly', dayOfMonth: 31, startDate: '2027-01-15' } as const;
    expect(previewOccurrences(r, 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(occurrenceDate({ ...r, startDate: '2028-01-01' }, 1)).toBe('2028-02-29');
  });
  it('startDate-аас өмнөх давталтыг алгасна', () => {
    const r = { frequency: 'monthly', dayOfMonth: 5, startDate: '2027-01-10' } as const;
    expect(previewOccurrences(r, 2)).toEqual(['2027-02-05', '2027-03-05']);
  });
  it('улирал бүр', () => {
    const r = { frequency: 'quarterly', dayOfMonth: 31, startDate: '2027-01-01' } as const;
    expect(previewOccurrences(r, 4)).toEqual(['2027-01-31', '2027-04-30', '2027-07-31', '2027-10-31']);
  });
  it('жил бүр, 2-р сарын 29', () => {
    const r = { frequency: 'yearly', dayOfMonth: 29, startDate: '2027-02-01' } as const;
    expect(previewOccurrences(r, 3)).toEqual(['2027-02-28', '2028-02-29', '2029-02-28']);
  });
  it('endDate (оруулаад) хүртэл', () => {
    const r = { frequency: 'monthly', dayOfMonth: 15, startDate: '2027-01-01', endDate: '2027-03-15' } as const;
    expect(previewOccurrences(r, 10)).toEqual(['2027-01-15', '2027-02-15', '2027-03-15']);
    expect(previewOccurrences({ ...r, endDate: '2027-03-14' }, 10)).toHaveLength(2);
  });
  it('after / upTo', () => {
    const r = { frequency: 'monthly', dayOfMonth: 1, startDate: '2027-01-01' } as const;
    expect(listOccurrences(r, { after: '2027-02-01', upTo: '2027-04-01', limit: 10 })).toEqual(['2027-03-01', '2027-04-01']);
  });
  it('тайлбарын орлуулалт', () => {
    expect(applyPlaceholders('Түрээс {year}/{month} ({period}) {year}', '2027-03-31')).toBe('Түрээс 2027/03 (2027-03) 2027');
  });
  it('өдрийн шошго', () => {
    expect(dayOfMonthLabel(31)).toBe('сарын сүүлийн өдөр');
    expect(dayOfMonthLabel(5)).toBe('5-ны өдөр');
  });
});

describe('нэг сард нэг давталт', () => {
  it('дүрэм өөрчлөгдсөн ч сүүлд үүссэн сарын үлдсэн хэсгийг алгасна', () => {
    const r = { frequency: 'monthly' as const, dayOfMonth: 20, startDate: '2027-01-01', endDate: null };
    expect(listOccurrences(r, { after: '2027-01-10', upTo: '2027-03-31', limit: 10 })).toEqual(['2027-02-20', '2027-03-20']);
  });
});
