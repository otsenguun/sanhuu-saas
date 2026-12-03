import { agingBucket, daysPastDue, documentFromSource, increaseDirection, remainingOf } from './arap.domain';

describe('arap domain', () => {
  it('remainingOf: дүн − тулгагдсан, 2 орон', () => {
    expect(remainingOf('1000.00', '250.5')).toBe('749.50');
    expect(remainingOf('0.3', '0.1')).toBe('0.20');
    expect(remainingOf('100', '100')).toBe('0.00');
  });

  it('daysPastDue: asOf − dueDate', () => {
    expect(daysPastDue('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysPastDue('2026-02-01', '2026-01-31')).toBe(-1);
    expect(daysPastDue('2026-03-01', '2026-03-01')).toBe(0);
  });

  it('agingBucket: хилийн утгууд', () => {
    expect(agingBucket(-5)).toBe('current');
    expect(agingBucket(0)).toBe('current');
    expect(agingBucket(1)).toBe('d1_30');
    expect(agingBucket(30)).toBe('d1_30');
    expect(agingBucket(31)).toBe('d31_60');
    expect(agingBucket(60)).toBe('d31_60');
    expect(agingBucket(61)).toBe('d61_90');
    expect(agingBucket(90)).toBe('d61_90');
    expect(agingBucket(91)).toBe('over90');
  });

  it('increaseDirection / documentFromSource', () => {
    expect(increaseDirection('receivable')).toBe('debit');
    expect(increaseDirection('payable')).toBe('credit');
    expect(documentFromSource('payroll')).toBe('payroll');
    expect(documentFromSource('manual')).toBe('other');
  });
});
