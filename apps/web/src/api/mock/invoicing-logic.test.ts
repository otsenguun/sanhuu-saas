import { describe, expect, it } from 'vitest';
import {
  agingBucket,
  appliedVatRate,
  buildAgingReport,
  buildVatRegister,
  computeLineAmounts,
  computeLines,
  daysBetween,
  formatInvoiceNumber,
  maxAllocation,
  paymentStatusOf,
  vatRateOn,
  type AgingSource,
  type VatSourceInvoice,
} from './invoicing-logic';

describe('line and VAT computation', () => {
  it('computes net = round(qty × price) and VAT = round(net × rate / 100)', () => {
    expect(computeLineAmounts('3', '1000.00', '10.00')).toEqual({ net: '3000.00', vat: '300.00', total: '3300.00' });
    expect(computeLineAmounts('2.5', '199.99', '10')).toEqual({ net: '499.98', vat: '50.00', total: '549.98' });
  });

  it('rounds half up on every step (never banker rounding)', () => {
    // 0.5 × 0.01 = 0.005 → 0.01
    expect(computeLineAmounts('0.5', '0.01', '0').net).toBe('0.01');
    // net 0.05 × 10% = 0.005 → 0.01
    expect(computeLineAmounts('1', '0.05', '10').vat).toBe('0.01');
    // net 1.15 × 10% = 0.115 → 0.12
    expect(computeLineAmounts('1', '1.15', '10').vat).toBe('0.12');
    // quantity with 4 decimals: 0.3333 × 100 = 33.33
    expect(computeLineAmounts('0.3333', '100.00', '0').net).toBe('33.33');
  });

  it('rounds VAT per line and sums the lines (not total × rate)', () => {
    const r = computeLines(
      [
        { quantity: '1', unitPrice: '0.05', vatTreatment: 'standard' },
        { quantity: '1', unitPrice: '0.05', vatTreatment: 'standard' },
        { quantity: '1', unitPrice: '0.05', vatTreatment: 'standard' },
      ],
      '10.00',
    );
    // each line VAT 0.005 → 0.01, total 0.03 (not round(0.15 × 10%) = 0.02)
    expect(r.lines.map((l) => l.vat)).toEqual(['0.01', '0.01', '0.01']);
    expect(r.net).toBe('0.15');
    expect(r.vat).toBe('0.03');
    expect(r.total).toBe('0.18');
  });

  it('applies the standard rate only to "standard"; zero/exempt/none → 0.00', () => {
    expect(appliedVatRate('standard', '10.00')).toBe('10.00');
    expect(appliedVatRate('zero', '10.00')).toBe('0.00');
    expect(appliedVatRate('exempt', '10.00')).toBe('0.00');
    expect(appliedVatRate('none', '10.00')).toBe('0.00');
    const r = computeLines(
      [
        { quantity: '1', unitPrice: '1000.00', vatTreatment: 'standard' },
        { quantity: '1', unitPrice: '1000.00', vatTreatment: 'zero' },
        { quantity: '1', unitPrice: '1000.00', vatTreatment: 'exempt' },
        { quantity: '1', unitPrice: '1000.00', vatTreatment: 'none' },
      ],
      '10.00',
    );
    expect(r.vat).toBe('100.00');
    expect(r.total).toBe('4100.00');
  });

  it('picks the latest VAT rate effective on the date', () => {
    const rates = [
      { id: '1', code: 'VAT', rate: '10.00', effectiveFrom: '2000-01-01', note: null },
      { id: '2', code: 'VAT', rate: '12.00', effectiveFrom: '2027-01-01', note: null },
    ];
    expect(vatRateOn(rates, '2026-12-31')).toBe('10.00');
    expect(vatRateOn(rates, '2027-01-01')).toBe('12.00');
    expect(vatRateOn(rates, '1999-12-31')).toBeNull();
  });

  it('formats БН-/ХН- numbers', () => {
    expect(formatInvoiceNumber('sales', 2026, 1)).toBe('БН-2026-000001');
    expect(formatInvoiceNumber('purchase', '2026', 123)).toBe('ХН-2026-000123');
  });

  it('derives payment status', () => {
    expect(paymentStatusOf('100.00', '0.00')).toBe('unpaid');
    expect(paymentStatusOf('100.00', '40.00')).toBe('partial');
    expect(paymentStatusOf('100.00', '100.00')).toBe('paid');
  });
});

describe('allocation limit', () => {
  it('is the smaller of the payment remainder and the invoice outstanding', () => {
    expect(maxAllocation('500.00', '300.00')).toBe('300.00');
    expect(maxAllocation('200.00', '300.00')).toBe('200.00');
    expect(maxAllocation('0.00', '300.00')).toBe('0.00');
    expect(maxAllocation('-5.00', '300.00')).toBe('0.00');
  });
});

describe('aging', () => {
  it('buckets by days past due', () => {
    expect(agingBucket(-5)).toBe('current');
    expect(agingBucket(0)).toBe('current');
    expect(agingBucket(1)).toBe('days1to30');
    expect(agingBucket(30)).toBe('days1to30');
    expect(agingBucket(31)).toBe('days31to60');
    expect(agingBucket(60)).toBe('days31to60');
    expect(agingBucket(61)).toBe('days61to90');
    expect(agingBucket(90)).toBe('days61to90');
    expect(agingBucket(91)).toBe('over90');
  });

  it('counts days across month and year boundaries', () => {
    expect(daysBetween('2026-01-31', '2026-03-01')).toBe(29);
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetween('2026-05-10', '2026-05-01')).toBe(-9);
  });

  const src = (id: string, partnerId: string, name: string, dueDate: string, outstanding: string, date = '2026-01-01'): AgingSource => ({
    invoiceId: id,
    number: `БН-2026-${id}`,
    partnerId,
    partnerName: name,
    registrationNumber: null,
    date,
    dueDate,
    totalAmount: outstanding,
    outstanding,
  });

  it('groups by partner, sums buckets and totals, skips paid and future invoices', () => {
    const report = buildAgingReport('sales', '2026-06-30', [
      src('1', 'p1', 'Бат', '2026-07-15', '100.00'), // not due
      src('2', 'p1', 'Бат', '2026-06-20', '200.00'), // 10 days
      src('3', 'p1', 'Бат', '2026-04-01', '300.00'), // 90 days
      src('4', 'p2', 'Ананд', '2026-01-01', '400.00'), // 180 days
      src('5', 'p2', 'Ананд', '2026-06-01', '0.00'), // paid, skipped
      src('6', 'p2', 'Ананд', '2026-08-01', '999.00', '2026-07-15'), // issued after asOf, skipped
    ]);
    expect(report.rows.map((r) => r.partnerName)).toEqual(['Ананд', 'Бат']);
    const bat = report.rows[1];
    expect(bat).toMatchObject({ current: '100.00', days1to30: '200.00', days61to90: '300.00', over90: '0.00', total: '600.00' });
    expect(bat.invoices.map((i) => i.bucket)).toEqual(['days61to90', 'days1to30', 'current']);
    expect(report.rows[0]).toMatchObject({ over90: '400.00', total: '400.00' });
    expect(report.totals).toEqual({
      current: '100.00',
      days1to30: '200.00',
      days31to60: '0.00',
      days61to90: '300.00',
      over90: '400.00',
      total: '1000.00',
    });
  });
});

describe('VAT register', () => {
  const inv = (patch: Partial<VatSourceInvoice>): VatSourceInvoice => ({
    invoiceId: 'i',
    kind: 'sales',
    number: 'БН-2026-000001',
    date: '2026-05-10',
    partnerName: 'Бат',
    partnerRegistrationNumber: null,
    supplierInvoiceNumber: null,
    status: 'posted',
    cancelDate: null,
    vatDeductible: true,
    lines: [{ vatTreatment: 'standard', net: '1000.00', vat: '100.00' }],
    ...patch,
  });

  it('totals output and input, and computes payable', () => {
    const reg = buildVatRegister(2026, 5, '2026-05-01', '2026-05-31', [
      inv({ invoiceId: 'a', number: 'БН-2026-000001' }),
      inv({
        invoiceId: 'b',
        number: 'БН-2026-000002',
        lines: [
          { vatTreatment: 'standard', net: '500.00', vat: '50.00' },
          { vatTreatment: 'zero', net: '200.00', vat: '0.00' },
          { vatTreatment: 'exempt', net: '300.00', vat: '0.00' },
        ],
      }),
      inv({ invoiceId: 'c', kind: 'purchase', number: 'ХН-2026-000001', lines: [{ vatTreatment: 'standard', net: '400.00', vat: '40.00' }] }),
      inv({ invoiceId: 'd', date: '2026-04-30' }), // other month
    ]);
    expect(reg.output.totals).toEqual({ taxableNet: '1500.00', zeroRatedNet: '200.00', exemptNet: '300.00', vat: '150.00' });
    expect(reg.input.totals.vat).toBe('40.00');
    expect(reg.outputVat).toBe('150.00');
    expect(reg.inputVat).toBe('40.00');
    expect(reg.difference).toBe('110.00');
    expect(reg.result).toBe('payable');
  });

  it('reports refundable when input exceeds output and skips non-deductible purchases', () => {
    const reg = buildVatRegister(2026, 5, '2026-05-01', '2026-05-31', [
      inv({ kind: 'purchase', number: 'ХН-2026-000001', lines: [{ vatTreatment: 'standard', net: '1000.00', vat: '100.00' }] }),
      inv({ kind: 'purchase', invoiceId: 'x', number: 'ХН-2026-000002', vatDeductible: false, lines: [{ vatTreatment: 'standard', net: '999.00', vat: '99.90' }] }),
    ]);
    expect(reg.input.rows).toHaveLength(1);
    expect(reg.difference).toBe('-100.00');
    expect(reg.result).toBe('refundable');
  });

  it('adds a negative row in the cancellation month and keeps the original in its own month', () => {
    const cancelled = inv({ status: 'cancelled', cancelDate: '2026-06-05' });
    const may = buildVatRegister(2026, 5, '2026-05-01', '2026-05-31', [cancelled]);
    expect(may.output.rows).toHaveLength(1);
    expect(may.output.rows[0].isCancellation).toBe(false);
    expect(may.outputVat).toBe('100.00');
    const june = buildVatRegister(2026, 6, '2026-06-01', '2026-06-30', [cancelled]);
    expect(june.output.rows).toHaveLength(1);
    expect(june.output.rows[0]).toMatchObject({ isCancellation: true, date: '2026-06-05', vat: '-100.00', taxableNet: '-1000.00' });
    expect(june.difference).toBe('-100.00');
    expect(june.result).toBe('refundable');
    // сар дотор цуцалсан бол хоёр мөр, цэвэр 0
    const same = buildVatRegister(2026, 5, '2026-05-01', '2026-05-31', [inv({ status: 'cancelled', cancelDate: '2026-05-20' })]);
    expect(same.output.rows).toHaveLength(2);
    expect(same.difference).toBe('0.00');
    expect(same.result).toBe('zero');
  });
});
