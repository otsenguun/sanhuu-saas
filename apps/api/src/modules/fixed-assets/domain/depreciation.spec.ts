import {
  addMonths,
  buildSchedule,
  chargeFor,
  type DepreciableAsset,
  decliningMonthAmount,
  lastDayOfMonth,
  monthsBetween,
  plannedAccumulated,
  startPeriod,
  straightLineAccumulated,
} from './depreciation';

const asset = (o: Partial<DepreciableAsset> = {}): DepreciableAsset => ({
  cost: '1000.00',
  salvageValue: '0.00',
  method: 'straight_line',
  decliningFactor: '2',
  usefulLifeMonths: 12,
  taxUsefulLifeMonths: 24,
  openingAccumulatedDepreciation: '0.00',
  openingTaxAccumulatedDepreciation: '0.00',
  openingPeriod: null,
  inServiceDate: '2026-01-15',
  ...o,
});

describe('month arithmetic', () => {
  it('adds, diffs, last day', () => {
    expect(addMonths('2026-11', 3)).toBe('2027-02');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthsBetween('2025-12', '2026-03')).toBe(3);
    expect(lastDayOfMonth(2028, 2)).toBe('2028-02-29');
    expect(lastDayOfMonth(2026, 4)).toBe('2026-04-30');
  });
  it('start period', () => {
    expect(startPeriod({ inServiceDate: '2026-12-31', openingPeriod: null })).toBe('2027-01');
    expect(startPeriod({ inServiceDate: '2026-01-10', openingPeriod: '2026-06' })).toBe('2026-07');
    expect(startPeriod({ inServiceDate: '2026-08-10', openingPeriod: '2026-06' })).toBe('2026-09');
  });
});

describe('straight line', () => {
  it('exact formula and cap', () => {
    expect(straightLineAccumulated('1000', 3, 1).toFixed(2)).toBe('333.33');
    expect(straightLineAccumulated('1000', 3, 2).toFixed(2)).toBe('666.67');
    expect(straightLineAccumulated('1000', 3, 3).toFixed(2)).toBe('1000.00');
    expect(straightLineAccumulated('1000', 3, 9).toFixed(2)).toBe('1000.00');
    expect(straightLineAccumulated('1000', 3, 0).toFixed(2)).toBe('0.00');
  });
  it('full life sums exactly to base with rounding', () => {
    const rows = buildSchedule(asset({ cost: '1000.00', salvageValue: '100.00', usefulLifeMonths: 7, taxUsefulLifeMonths: 7 }));
    expect(rows).toHaveLength(7);
    expect(rows[0].period).toBe('2026-02');
    expect(rows[6].accumulated.toFixed(2)).toBe('900.00');
    expect(rows[6].netBookValue.toFixed(2)).toBe('100.00');
    const sum = rows.reduce((s, r) => s.plus(r.amount), rows[0].amount.minus(rows[0].amount));
    expect(sum.toFixed(2)).toBe('900.00');
    expect(rows[6].taxAccumulated.toFixed(2)).toBe('1000.00');
  });
});

describe('declining balance', () => {
  it('month amount rules', () => {
    expect(decliningMonthAmount('1000', '0', '2', 10, 10).toFixed(2)).toBe('200.00');
    expect(decliningMonthAmount('100', '0', '2', 10, 2).toFixed(2)).toBe('50.00');
    expect(decliningMonthAmount('33.33', '10', '2', 10, 1).toFixed(2)).toBe('23.33');
    expect(decliningMonthAmount('105', '100', '2', 10, 5).toFixed(2)).toBe('5.00');
    expect(decliningMonthAmount('100', '100', '2', 10, 5).toFixed(2)).toBe('0.00');
  });
  it('schedule respects salvage and ends at salvage in last life month', () => {
    const rows = buildSchedule(
      asset({ method: 'declining_balance', usefulLifeMonths: 10, salvageValue: '100.00', taxUsefulLifeMonths: 10 }),
    );
    expect(rows[0].amount.toFixed(2)).toBe('200.00');
    expect(rows[1].amount.toFixed(2)).toBe('160.00');
    for (const r of rows) expect(r.netBookValue.gte(100)).toBe(true);
    expect(rows.find((r) => r.period === '2026-11')!.netBookValue.toFixed(2)).toBe('100.00');
    expect(rows[rows.length - 1].netBookValue.toFixed(2)).toBe('100.00');
  });
  it('opening continuation matches the full schedule', () => {
    const base = { method: 'declining_balance' as const, usefulLifeMonths: 10, taxUsefulLifeMonths: 10 };
    const full = buildSchedule(asset(base));
    const cont = buildSchedule(
      asset({ ...base, openingAccumulatedDepreciation: '360.00', openingTaxAccumulatedDepreciation: '200.00', openingPeriod: '2026-03' }),
    );
    expect(cont[0].period).toBe('2026-04');
    expect(cont.map((r) => r.amount.toFixed(2))).toEqual(full.slice(2).map((r) => r.amount.toFixed(2)));
    expect(cont[cont.length - 1].netBookValue.toFixed(2)).toBe('0.00');
  });
});

describe('straight line with opening / tax', () => {
  it('continues from opening using S(M)', () => {
    const a = asset({ openingAccumulatedDepreciation: '250.00', openingTaxAccumulatedDepreciation: '125.00', openingPeriod: '2026-03' });
    expect(chargeFor(a, '2026-04', '250.00', '125.00').amount.toFixed(2)).toBe('0.00');
    expect(chargeFor(a, '2026-05', '250.00', '125.00').amount.toFixed(2)).toBe('83.33');
    const rows = buildSchedule(a);
    expect(rows[0].period).toBe('2026-04');
    expect(rows[rows.length - 1].accumulated.toFixed(2)).toBe('1000.00');
    expect(rows[rows.length - 1].taxAccumulated.toFixed(2)).toBe('1000.00');
  });
  it('tax schedule on cost ignoring salvage', () => {
    const rows = buildSchedule(asset({ salvageValue: '200.00', taxUsefulLifeMonths: 4, usefulLifeMonths: 2 }));
    expect(rows.map((r) => r.taxAmount.toFixed(2))).toEqual(['250.00', '250.00', '250.00', '250.00']);
    expect(rows[1].accumulated.toFixed(2)).toBe('800.00');
    expect(rows[3].accumulated.toFixed(2)).toBe('800.00');
  });
  it('catch-up charge covers missed months; before start = 0', () => {
    const a = asset();
    expect(chargeFor(a, '2026-01', '0', '0').amount.toFixed(2)).toBe('0.00');
    expect(plannedAccumulated(a, '2026-04').accumulated.toFixed(2)).toBe('250.00');
    expect(chargeFor(a, '2026-04', '0', '0').amount.toFixed(2)).toBe('250.00');
    expect(chargeFor(a, '2026-04', '300', '0').amount.toFixed(2)).toBe('0.00');
  });
});

describe('эхний үлдэгдэл n-ийг шилжүүлэхгүй (регресс)', () => {
  it('S(M)-ийн n-ийг жинхэнэ эхлэх сараас тоолно; openingPeriod-ийн дараагийн сараас бодно', () => {
    // суурь = 1200 − 200 = 1000, 12 сар → сард 83.33; эхлэх сар 2026-02; opening 100 нь 2026-02-ын эцэст
    const a = asset({ cost: '1200.00', salvageValue: '200.00', usefulLifeMonths: 12, openingAccumulatedDepreciation: '100.00', openingPeriod: '2026-02' });
    expect(chargeFor(a, '2026-03', '100.00', '0.00').amount.toFixed(2)).toBe('66.67'); // S(2) = 166.67 − 100
    expect(chargeFor(a, '2026-04', '166.67', '0.00').amount.toFixed(2)).toBe('83.33'); // S(3) = 250.00 − 166.67
    expect(buildSchedule(a)[0].period).toBe('2026-03');
  });
});
