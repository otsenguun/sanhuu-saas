import { allowedTreatments, buildPostingLines, computeLine, roundMoney, sumLines } from './amounts';

describe('invoicing amounts', () => {
  it('computes net, VAT and total for a standard line', () => {
    expect(computeLine({ quantity: '3', unitPrice: '1000.00', vatTreatment: 'standard' }, '10')).toEqual({
      vatRate: '10.00',
      netAmount: '3000.00',
      vatAmount: '300.00',
      totalAmount: '3300.00',
    });
  });

  it('rounds net and VAT per line half-up to 2 decimals', () => {
    // 1.5 × 0.03 = 0.045 → 0.05 (half-up); VAT 0.005 → 0.01
    expect(computeLine({ quantity: '1.5', unitPrice: '0.03', vatTreatment: 'standard' }, '10')).toEqual({
      vatRate: '10.00',
      netAmount: '0.05',
      vatAmount: '0.01',
      totalAmount: '0.06',
    });
    // 0.3333 × 100.00 = 33.33; VAT 3.333 → 3.33
    expect(computeLine({ quantity: '0.3333', unitPrice: '100.00', vatTreatment: 'standard' }, '10').vatAmount).toBe('3.33');
    // 12.35 × 10% = 1.235 → 1.24 (not banker's rounding)
    expect(computeLine({ quantity: '1', unitPrice: '12.35', vatTreatment: 'standard' }, '10').vatAmount).toBe('1.24');
  });

  it('per-line rounding differs from rounding the header (documented rule)', () => {
    const lines = [1, 2, 3].map(() => computeLine({ quantity: '1', unitPrice: '0.15', vatTreatment: 'standard' }, '10'));
    // each 0.015 → 0.02, sum 0.06 (header rounding would give 0.05)
    expect(sumLines(lines)).toEqual({ netAmount: '0.45', vatAmount: '0.06', totalAmount: '0.51' });
  });

  it('zero / exempt / none have no VAT', () => {
    for (const t of ['zero', 'exempt', 'none'] as const) {
      expect(computeLine({ quantity: '2', unitPrice: '50.00', vatTreatment: t }, '10')).toEqual({
        vatRate: '0.00',
        netAmount: '100.00',
        vatAmount: '0.00',
        totalAmount: '100.00',
      });
    }
  });

  it('keeps precision for large quantity × price', () => {
    const r = computeLine({ quantity: '999999999999999.9999', unitPrice: '99999.99', vatTreatment: 'none' }, null);
    expect(r.netAmount).toBe('99999989999999999990.00');
  });

  it('rejects lines that round to zero and missing rate for standard', () => {
    expect(() => computeLine({ quantity: '0.0001', unitPrice: '0.01', vatTreatment: 'none' }, null)).toThrow();
    expect(() => computeLine({ quantity: '1', unitPrice: '1.00', vatTreatment: 'standard' }, null)).toThrow();
  });

  it('roundMoney is half-up', () => {
    expect(roundMoney('2.345').toFixed(2)).toBe('2.35');
    expect(roundMoney('2.344').toFixed(2)).toBe('2.34');
  });

  it('non-VAT-payer companies may only use none', () => {
    expect(allowedTreatments(false)).toEqual(['none']);
    expect(allowedTreatments(true)).toEqual(['standard', 'zero', 'exempt', 'none']);
  });

  const lines = [
    { accountId: 'rev1', description: 'A', netAmount: '1000.00', vatAmount: '100.00' },
    { accountId: 'rev2', description: 'B', netAmount: '500.00', vatAmount: '0.00' },
  ];

  it('builds balanced sales posting: Dr AR total, Cr revenue per line, Cr output VAT', () => {
    const p = buildPostingLines({
      kind: 'sales',
      partyAccountId: 'ar',
      vatAccountId: 'vat',
      partnerId: 'p1',
      partyDescription: 'БН',
      vatDeductible: true,
      lines,
    });
    expect(p.map((l) => [l.accountId, l.debit, l.credit, l.partnerId])).toEqual([
      ['ar', '1600.00', '0.00', 'p1'],
      ['rev1', '0.00', '1000.00', null],
      ['rev2', '0.00', '500.00', null],
      ['vat', '0.00', '100.00', null],
    ]);
  });

  it('builds purchase posting with deductible input VAT', () => {
    const p = buildPostingLines({
      kind: 'purchase',
      partyAccountId: 'ap',
      vatAccountId: 'ivat',
      partnerId: 's1',
      partyDescription: 'ХН',
      vatDeductible: true,
      lines,
    });
    expect(p.map((l) => [l.accountId, l.debit, l.credit, l.partnerId])).toEqual([
      ['rev1', '1000.00', '0.00', null],
      ['rev2', '500.00', '0.00', null],
      ['ivat', '100.00', '0.00', null],
      ['ap', '0.00', '1600.00', 's1'],
    ]);
  });

  it('capitalizes non-deductible VAT into the line account', () => {
    const p = buildPostingLines({
      kind: 'purchase',
      partyAccountId: 'ap',
      vatAccountId: null,
      partnerId: 's1',
      partyDescription: 'ХН',
      vatDeductible: false,
      lines,
    });
    expect(p.map((l) => [l.accountId, l.debit, l.credit])).toEqual([
      ['rev1', '1100.00', '0.00'],
      ['rev2', '500.00', '0.00'],
      ['ap', '0.00', '1600.00'],
    ]);
  });

  it('omits the VAT line when there is no VAT', () => {
    const p = buildPostingLines({
      kind: 'sales',
      partyAccountId: 'ar',
      vatAccountId: null,
      partnerId: 'p1',
      partyDescription: 'БН',
      vatDeductible: true,
      lines: [lines[1]],
    });
    expect(p).toHaveLength(2);
  });
});
