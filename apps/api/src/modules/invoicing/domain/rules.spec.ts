import {
  bucketFor,
  buildAging,
  checkAllocation,
  daysBetween,
  formatInvoiceNumber,
  monthRange,
  paymentStatusOf,
  pickRate,
  vatResult,
} from './rules';

describe('invoicing rules', () => {
  it('formats gapless invoice numbers per series', () => {
    expect(formatInvoiceNumber('sales', 2026, 1)).toBe('БН-2026-000001');
    expect(formatInvoiceNumber('purchase', 2026, 123)).toBe('ХН-2026-000123');
    expect(() => formatInvoiceNumber('sales', 2026, 0)).toThrow();
  });

  describe('pickRate (effective-dated lookup)', () => {
    const rows = [
      { rate: '15.0000', effectiveFrom: '2000-01-01' },
      { rate: '10.0000', effectiveFrom: '2007-01-01' },
      { rate: '12.0000', effectiveFrom: '2027-07-01' },
    ];
    it('picks the latest row effective on the date', () => {
      expect(pickRate(rows, '2006-12-31')?.rate).toBe('15.0000');
      expect(pickRate(rows, '2007-01-01')?.rate).toBe('10.0000');
      expect(pickRate(rows, '2026-11-30')?.rate).toBe('10.0000');
      expect(pickRate(rows, '2027-07-01')?.rate).toBe('12.0000');
    });
    it('returns undefined before the first row and is order-independent', () => {
      expect(pickRate(rows, '1999-12-31')).toBeUndefined();
      expect(pickRate([...rows].reverse(), '2026-01-01')?.rate).toBe('10.0000');
    });
  });

  it('derives payment status', () => {
    expect(paymentStatusOf('100.00', '0')).toBe('unpaid');
    expect(paymentStatusOf('100.00', '0.01')).toBe('partial');
    expect(paymentStatusOf('100.00', '100.00')).toBe('paid');
  });

  describe('checkAllocation', () => {
    const base = { docAmount: '1000.00', docAllocated: '300.00', invoiceTotal: '800.00', invoicePaid: '100.00' };
    it('accepts amounts within both limits', () => {
      expect(checkAllocation({ ...base, amount: '700.00' })).toEqual([]);
    });
    it('rejects over the document remainder', () => {
      expect(checkAllocation({ ...base, docAllocated: '500.00', amount: '600.00' })).toHaveLength(1);
    });
    it('rejects over the invoice outstanding', () => {
      const errs = checkAllocation({ ...base, amount: '700.01' });
      expect(errs).toHaveLength(2);
      expect(errs[1]).toContain('нэхэмжлэхийн');
    });
    it('rejects non-positive amounts', () => {
      expect(checkAllocation({ ...base, amount: '0' }).length).toBeGreaterThan(0);
    });
  });

  it('buckets days past due', () => {
    expect(daysBetween('2026-01-31', '2026-03-01')).toBe(29);
    expect([-5, 0, 1, 30, 31, 60, 61, 90, 91, 400].map(bucketFor)).toEqual([
      'current',
      'current',
      'days1to30',
      'days1to30',
      'days31to60',
      'days31to60',
      'days61to90',
      'days61to90',
      'over90',
      'over90',
    ]);
  });

  it('builds aging grouped by partner, skipping settled invoices', () => {
    const inv = (partnerId: string, partnerName: string, number: string, dueDate: string, total: string, paid: string) => ({
      partnerId,
      partnerName,
      registrationNumber: null,
      invoiceId: number,
      number,
      date: '2026-01-01',
      dueDate,
      totalAmount: total,
      paidAmount: paid,
    });
    const r = buildAging(
      [
        inv('b', 'Бат', 'БН-1', '2026-06-30', '100.00', '0'), // current
        inv('b', 'Бат', 'БН-2', '2026-05-31', '200.00', '50.00'), // 30 days
        inv('a', 'Алтан', 'БН-3', '2026-02-01', '300.00', '0'), // 149 days
        inv('a', 'Алтан', 'БН-4', '2026-04-01', '400.00', '400.00'), // settled
      ],
      '2026-06-30',
    );
    expect(r.rows.map((x) => x.partnerName)).toEqual(['Алтан', 'Бат']);
    expect(r.rows[1]).toMatchObject({ current: '100.00', days1to30: '150.00', total: '250.00' });
    expect(r.rows[0]).toMatchObject({ over90: '300.00', total: '300.00' });
    expect(r.rows[0].invoices).toHaveLength(1);
    expect(r.totals).toEqual({
      current: '100.00',
      days1to30: '150.00',
      days31to60: '0.00',
      days61to90: '0.00',
      over90: '300.00',
      total: '550.00',
    });
  });

  it('computes VAT payable / refundable and month ranges', () => {
    expect(vatResult('300.00', '100.00')).toEqual({ difference: '200.00', result: 'payable' });
    expect(vatResult('100.00', '300.00')).toEqual({ difference: '-200.00', result: 'refundable' });
    expect(vatResult('0', '0').result).toBe('zero');
    expect(monthRange(2026, 2)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange(2028, 2).to).toBe('2028-02-29');
    expect(monthRange(2026, 12)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});
