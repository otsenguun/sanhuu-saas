import { describe, expect, it } from 'vitest';
import { addMonths, buildSchedule, monthAmounts, startPeriodOf, type DepInput } from './fixed-assets-logic';

const asset = (p: Partial<DepInput> = {}): DepInput => ({
  cost: '1200.00',
  salvageValue: '0.00',
  method: 'straight_line',
  decliningFactor: '2',
  usefulLifeMonths: 12,
  taxUsefulLifeMonths: 24,
  inServiceDate: '2026-01-15',
  openingPeriod: null,
  openingAccumulatedDepreciation: '0.00',
  openingTaxAccumulatedDepreciation: '0.00',
  ...p,
});

describe('fixed-assets mock math', () => {
  it('starts depreciation the month after in-service, respecting opening period', () => {
    expect(startPeriodOf('2026-01-31', null)).toBe('2026-02');
    expect(startPeriodOf('2025-12-01', '2026-03')).toBe('2026-04');
    expect(startPeriodOf('2026-05-01', '2026-03')).toBe('2026-06');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });

  it('straight line: zero before start, catches up skipped months', () => {
    const a = asset();
    expect(monthAmounts(a, '2026-01', 0, 0).amount.toFixed(2)).toBe('0.00');
    expect(monthAmounts(a, '2026-02', 0, 0).amount.toFixed(2)).toBe('100.00');
    expect(monthAmounts(a, '2026-03', 0, 0).amount.toFixed(2)).toBe('200.00');
    expect(monthAmounts(a, '2026-03', 100, 50).taxAmount.toFixed(2)).toBe('50.00');
  });

  it('rounds and finishes exactly at the base', () => {
    const a = asset({ cost: '1000.00', usefulLifeMonths: 3, taxUsefulLifeMonths: 3 });
    const rows = buildSchedule(a, new Map());
    expect(rows.map((r) => r.amount)).toEqual(['333.33', '333.34', '333.33']);
    expect(rows.at(-1)!.accumulated).toBe('1000.00');
    expect(rows.at(-1)!.netBookValue).toBe('0.00');
  });

  it('salvage reduces the base but tax ignores it; opening accumulated continues', () => {
    const a = asset({ salvageValue: '200.00', openingPeriod: '2026-02', openingAccumulatedDepreciation: '100.00', openingTaxAccumulatedDepreciation: '50.00' });
    const rows = buildSchedule(a, new Map());
    // Эхний үлдэгдэл 2026-02-ыг хамарна; n-ийг жинхэнэ эхлэх сараас (2026-02) тоолно → 3-р сар: S = 166.67 − 100 = 66.67
    expect(rows[0].period).toBe('2026-03');
    expect(rows[0].amount).toBe('66.67');
    expect(rows.at(-1)!.accumulated).toBe('1000.00');
    expect(rows.at(-1)!.taxAccumulated).toBe('1200.00');
  });

  it('marks posted months using their actual amounts and stops before disposal', () => {
    const rows = buildSchedule(asset(), new Map([['2026-02', { amount: '100.00', taxAmount: '50.00' }]]), '2026-05');
    expect(rows.map((r) => r.period)).toEqual(['2026-02', '2026-03', '2026-04']);
    expect(rows.map((r) => r.posted)).toEqual([true, false, false]);
  });
});
