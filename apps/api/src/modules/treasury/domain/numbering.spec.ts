import { formatCashDocNumber, seriesFor } from './numbering';

describe('cash document numbering', () => {
  it('maps kind × type to the КО/КЗ/БО/БЗ series', () => {
    expect(seriesFor('cash', 'receipt')).toBe('КО');
    expect(seriesFor('cash', 'payment')).toBe('КЗ');
    expect(seriesFor('bank', 'receipt')).toBe('БО');
    expect(seriesFor('bank', 'payment')).toBe('БЗ');
  });

  it('formats series-year-000001', () => {
    expect(formatCashDocNumber('КО', 2026, 1)).toBe('КО-2026-000001');
    expect(formatCashDocNumber('БЗ', 2027, 123456)).toBe('БЗ-2027-123456');
  });

  it('rejects invalid input', () => {
    expect(() => formatCashDocNumber('ЖБ', 2026, 1)).toThrow();
    expect(() => formatCashDocNumber('КО', 26, 1)).toThrow();
    expect(() => formatCashDocNumber('КО', 2026, 0)).toThrow();
  });
});
