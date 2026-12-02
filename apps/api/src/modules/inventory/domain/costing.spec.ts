import { adjustmentDiff, averageCost, fifoIssue, InsufficientStockError, receiptAmount, round2, weightedAverageIssue } from './costing';

describe('inventory costing', () => {
  it('round2 half-up, receiptAmount', () => {
    expect(round2('1.005').toFixed(2)).toBe('1.01');
    expect(round2('2.675').toFixed(2)).toBe('2.68');
    expect(receiptAmount('3', '3.3333').toFixed(2)).toBe('10.00');
    expect(receiptAmount('0.5', '0.01').toFixed(2)).toBe('0.01');
  });

  it('weighted average issue', () => {
    const r = weightedAverageIssue('10', '1000.00', '4');
    expect(r.amount.toFixed(2)).toBe('400.00');
    expect(r.unitCost.toFixed(6)).toBe('100.000000');
  });

  it('weighted average: rounding and exact remainder on full issue', () => {
    // 3 ш, 100 -> 33.33, 33.33, last takes the exact remainder
    let qty = 3;
    let amt = '100.00';
    const out: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = weightedAverageIssue(String(qty), amt, '1');
      out.push(r.amount.toFixed(2));
      qty -= 1;
      amt = (Number(amt) - Number(r.amount)).toFixed(2);
    }
    expect(out).toEqual(['33.33', '33.34', '33.33']);
    expect(amt).toBe('0.00');
  });

  it('weighted average: insufficient stock', () => {
    expect(() => weightedAverageIssue('2', '10.00', '3')).toThrow(InsufficientStockError);
    expect(averageCost('0', '0')).toBeNull();
    expect(averageCost('4', '10')!.toFixed(2)).toBe('2.50');
  });

  it('fifo spans several layers', () => {
    const layers = [
      { id: 'a', remaining: '5', unitCost: '10' },
      { id: 'b', remaining: '5', unitCost: '12' },
      { id: 'c', remaining: '5', unitCost: '15' },
    ];
    const r = fifoIssue(layers, '8');
    expect(r.amount.toFixed(2)).toBe('86.00');
    expect(r.consumptions.map((c) => [c.layerId, c.quantity.toFixed(4), c.amount.toFixed(2)])).toEqual([
      ['a', '5.0000', '50.00'],
      ['b', '3.0000', '36.00'],
    ]);
    expect(r.unitCost.toFixed(6)).toBe('10.750000');
  });

  it('fifo skips empty layers and rejects insufficient', () => {
    const layers = [
      { id: 'a', remaining: '0', unitCost: '10' },
      { id: 'b', remaining: '2', unitCost: '12.5' },
    ];
    expect(fifoIssue(layers, '2').amount.toFixed(2)).toBe('25.00');
    expect(() => fifoIssue(layers, '3')).toThrow(InsufficientStockError);
  });

  it('fifo full issue absorbs rounding into balance remainder', () => {
    const layers = [
      { id: 'a', remaining: '1', unitCost: '0.333333' },
      { id: 'b', remaining: '2', unitCost: '0.333333' },
    ];
    expect(fifoIssue(layers, '3', { quantity: '3', amount: '1.00' }).amount.toFixed(2)).toBe('1.00');
    expect(fifoIssue(layers, '3', { quantity: '3', amount: '1.01' }).amount.toFixed(2)).toBe('1.01');
  });

  it('adjustment diff', () => {
    expect(adjustmentDiff('10', '7').kind).toBe('shortage');
    expect(adjustmentDiff('10', '7').diff.toFixed(4)).toBe('-3.0000');
    expect(adjustmentDiff('10', '12.5').kind).toBe('surplus');
    expect(adjustmentDiff('10', '10').kind).toBe('none');
  });
});
