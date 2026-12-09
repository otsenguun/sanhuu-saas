import { describe, expect, it } from 'vitest';
import { defaultOpeningDate, mergeOpeningRows, normalizeNumber, openingTotal, parseOpeningPaste } from './inventory-opening';

const items = [
  { id: 'a', code: 'БР-001' },
  { id: 'b', code: 'БР-002' },
];

describe('parseOpeningPaste', () => {
  it('parses tab, semicolon and comma separators', () => {
    const r = parseOpeningPaste('БР-001\t10\t1500.5\nБР-002;2,5;100\nбр-001,1,2', items);
    expect(r.rows.map((x) => [x.itemId, x.quantity, x.unitCost])).toEqual([
      ['a', '10', '1500.5'],
      ['b', '2.5', '100'],
    ]);
    expect(r.errors).toEqual([expect.objectContaining({ line: 3, message: expect.stringContaining('давхардсан') })]);
  });
  it('skips header and blank lines', () => {
    const r = parseOpeningPaste('Код\tТоо\tНэгж өртөг\n\nБР-001\t3\t10\r\n', items);
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].line).toBe(3);
  });
  it('reports unknown codes and bad numbers', () => {
    const r = parseOpeningPaste('XX\t1\t1\nБР-001\t0\t5\nБР-002\t1.12345\t5\nБР-002\t1\t-5\nБР-002\t1', items);
    expect(r.rows).toEqual([]);
    expect(r.errors.map((e) => e.line)).toEqual([1, 2, 3, 4, 5]);
    expect(r.errors[0].message).toContain('XX');
  });
});

describe('normalizeNumber', () => {
  it('handles comma vs dot decimals and thousands', () => {
    expect(normalizeNumber('1,5')).toBe('1.5');
    expect(normalizeNumber('1.5')).toBe('1.5');
    expect(normalizeNumber('1,234.56')).toBe('1234.56');
    expect(normalizeNumber('1.234,56')).toBe('1234.56');
    expect(normalizeNumber('1,234,567')).toBe('1234567');
    expect(normalizeNumber('1 234,5')).toBe('1234.5');
    expect(normalizeNumber('abc')).toBeNull();
  });
});

describe('opening math', () => {
  it('computes totals with decimal precision', () => {
    expect(openingTotal([{ quantity: '0.1', unitCost: '0.2' }, { quantity: '3', unitCost: '1.005' }, { quantity: '', unitCost: '5' }])).toBe('3.04');
  });
  it('merges rows replacing existing items and dropping blanks', () => {
    let n = 0;
    const out = mergeOpeningRows(
      [
        { key: 'x', itemId: 'a', quantity: '1', unitCost: '1' },
        { key: 'y', itemId: '', quantity: '', unitCost: '' },
      ],
      [
        { line: 1, code: 'БР-001', itemId: 'a', quantity: '5', unitCost: '2' },
        { line: 2, code: 'БР-002', itemId: 'b', quantity: '1', unitCost: '3' },
      ],
      () => `k${++n}`,
    );
    expect(out).toEqual([
      { key: 'x', itemId: 'a', quantity: '5', unitCost: '2' },
      { key: 'k1', itemId: 'b', quantity: '1', unitCost: '3' },
    ]);
  });
  it('default date', () => {
    expect(defaultOpeningDate('2026-01-01', '2026-12-10')).toBe('2026-01-01');
    expect(defaultOpeningDate(null, '2026-12-10')).toBe('2026-01-01');
  });
});
