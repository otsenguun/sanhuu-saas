import { averageCost, fmtMoney, fmtQty, runningBalances, splitInOut } from './report-math';

describe('inventory report math', () => {
  it('formats quantities and money', () => {
    expect(fmtQty('1.5')).toBe('1.5000');
    expect(fmtQty(null)).toBe('0.0000');
    expect(fmtMoney('10')).toBe('10.00');
  });

  it('averageCost rounds to 6 dp and returns null for zero quantity', () => {
    expect(averageCost('100.00', '3.0000')).toBe('33.333333');
    expect(averageCost('200.00', '3.0000')).toBe('66.666667');
    expect(averageCost('0.00', '0.0000')).toBeNull();
  });

  it('runningBalances accumulates from opening without float drift', () => {
    const r = runningBalances({ quantity: '0.1000', amount: '0.10' }, [
      { quantity: '0.2000', amount: '0.20' },
      { quantity: '-0.3000', amount: '-0.30' },
    ]);
    expect(r).toEqual([
      { balanceQuantity: '0.3000', balanceAmount: '0.30' },
      { balanceQuantity: '0.0000', balanceAmount: '0.00' },
    ]);
  });

  it('splitInOut separates sign', () => {
    expect(splitInOut('2.5')).toEqual({ inQuantity: '2.5000', outQuantity: null });
    expect(splitInOut('-2.5')).toEqual({ inQuantity: null, outQuantity: '2.5000' });
  });
});
