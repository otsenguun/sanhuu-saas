import Decimal from 'decimal.js';
import {
  sumMoney,
  type AgingBucket,
  type AgingReport,
  type AgingRow,
  type InvoiceKind,
  type PaymentStatus,
  type VatRegister,
  type VatRegisterRow,
  type VatRegisterSection,
  type VatResult,
  type VatTreatment,
} from '@sanhuu/shared';

/**
 * Mock backend-ийн нэхэмжлэхийн цэвэр (pure) тооцооллын логик. Тестлэгдсэн.
 * Бүх мөнгөн тооцоо decimal.js-ээр, ROUND_HALF_UP.
 */

export { appliedVatRate, computeLineAmounts, computeLines, maxAllocation, round2, vatRateOn } from '@/lib/invoice-calc';
export type { CalcLine, CalcResult, LineAmounts } from '@/lib/invoice-calc';

export const invoicePrefix = (kind: InvoiceKind): string => (kind === 'sales' ? 'БН' : 'ХН');

export function formatInvoiceNumber(kind: InvoiceKind, year: number | string, seq: number): string {
  return `${invoicePrefix(kind)}-${year}-${String(seq).padStart(6, '0')}`;
}

export function paymentStatusOf(total: Decimal.Value, paid: Decimal.Value): PaymentStatus {
  const p = new Decimal(paid);
  if (p.lte(0)) return 'unpaid';
  return p.gte(total) ? 'paid' : 'partial';
}

/* ---------------- Насжилт ---------------- */

export function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export function agingBucket(daysPastDue: number): AgingBucket {
  if (daysPastDue <= 0) return 'current';
  if (daysPastDue <= 30) return 'days1to30';
  if (daysPastDue <= 60) return 'days31to60';
  if (daysPastDue <= 90) return 'days61to90';
  return 'over90';
}

export type AgingSource = {
  invoiceId: string;
  number: string;
  partnerId: string;
  partnerName: string;
  registrationNumber: string | null;
  date: string;
  dueDate: string;
  totalAmount: string;
  outstanding: string;
};

const BUCKETS: AgingBucket[] = ['current', 'days1to30', 'days31to60', 'days61to90', 'over90'];

export function buildAgingReport(kind: InvoiceKind, asOf: string, sources: AgingSource[]): AgingReport {
  const byPartner = new Map<string, AgingRow>();
  for (const s of sources) {
    if (s.date > asOf || new Decimal(s.outstanding).lte(0)) continue;
    const daysPastDue = daysBetween(s.dueDate, asOf);
    const bucket = agingBucket(daysPastDue);
    let row = byPartner.get(s.partnerId);
    if (!row) {
      row = {
        partnerId: s.partnerId,
        partnerName: s.partnerName,
        registrationNumber: s.registrationNumber,
        current: '0.00',
        days1to30: '0.00',
        days31to60: '0.00',
        days61to90: '0.00',
        over90: '0.00',
        total: '0.00',
        invoices: [],
      };
      byPartner.set(s.partnerId, row);
    }
    row.invoices.push({
      invoiceId: s.invoiceId,
      number: s.number,
      date: s.date,
      dueDate: s.dueDate,
      daysPastDue,
      bucket,
      totalAmount: s.totalAmount,
      outstanding: s.outstanding,
    });
    row[bucket] = new Decimal(row[bucket]).plus(s.outstanding).toFixed(2);
    row.total = new Decimal(row.total).plus(s.outstanding).toFixed(2);
  }
  const rows = [...byPartner.values()].sort((a, b) => a.partnerName.localeCompare(b.partnerName, 'mn'));
  for (const r of rows) r.invoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number.localeCompare(b.number));
  const totals = { current: '0.00', days1to30: '0.00', days31to60: '0.00', days61to90: '0.00', over90: '0.00', total: '0.00' };
  for (const b of [...BUCKETS, 'total'] as const) totals[b] = sumMoney(rows.map((r) => r[b]));
  return { kind, asOf, rows, totals };
}

/* ---------------- НӨАТ-ын бүртгэл ---------------- */

export type VatSourceLine = { vatTreatment: VatTreatment; net: string; vat: string };
export type VatSourceInvoice = {
  invoiceId: string;
  kind: InvoiceKind;
  number: string;
  date: string;
  partnerName: string;
  partnerRegistrationNumber: string | null;
  supplierInvoiceNumber: string | null;
  status: 'posted' | 'cancelled';
  cancelDate: string | null;
  /** purchase: НӨАТ-ын авлагад бичигдсэн эсэх; sales: үргэлж true */
  vatDeductible: boolean;
  lines: VatSourceLine[];
};

function vatCols(inv: VatSourceInvoice, sign: 1 | -1): Pick<VatRegisterRow, 'taxableNet' | 'zeroRatedNet' | 'exemptNet' | 'vat'> {
  const sum = (t: VatTreatment | 'taxable') =>
    sumMoney(inv.lines.filter((l) => (t === 'taxable' ? l.vatTreatment === 'standard' : l.vatTreatment === t)).map((l) => l.net));
  const signed = (v: string) => new Decimal(v).times(sign).toFixed(2);
  return {
    taxableNet: signed(sum('taxable')),
    zeroRatedNet: signed(sum('zero')),
    exemptNet: signed(sum('exempt')),
    vat: signed(sumMoney(inv.lines.map((l) => l.vat))),
  };
}

function section(rows: VatRegisterRow[]): VatRegisterSection {
  return {
    rows,
    totals: {
      taxableNet: sumMoney(rows.map((r) => r.taxableNet)),
      zeroRatedNet: sumMoney(rows.map((r) => r.zeroRatedNet)),
      exemptNet: sumMoney(rows.map((r) => r.exemptNet)),
      vat: sumMoney(rows.map((r) => r.vat)),
    },
  };
}

/**
 * Сарын НӨАТ-ын бүртгэл: батлагдсан нэхэмжлэх (огноо сард) + өмнө бүртгэгдсэнийг энэ сард цуцалсан бол сөрөг мөр.
 * Борлуулалт: output; худалдан авалт: зөвхөн vatDeductible. difference = output − input.
 */
export function buildVatRegister(year: number, month: number, from: string, to: string, invoices: VatSourceInvoice[]): VatRegister {
  const out: VatRegisterRow[] = [];
  const inn: VatRegisterRow[] = [];
  const inRange = (d: string) => d >= from && d <= to;
  const push = (inv: VatSourceInvoice, date: string, sign: 1 | -1) => {
    if (inv.kind === 'purchase' && !inv.vatDeductible) return;
    const row: VatRegisterRow = {
      invoiceId: inv.invoiceId,
      kind: inv.kind,
      number: inv.number,
      date,
      partnerName: inv.partnerName,
      partnerRegistrationNumber: inv.partnerRegistrationNumber,
      supplierInvoiceNumber: inv.supplierInvoiceNumber,
      isCancellation: sign === -1,
      ...vatCols(inv, sign),
    };
    (inv.kind === 'sales' ? out : inn).push(row);
  };
  for (const inv of invoices) {
    if (inRange(inv.date)) push(inv, inv.date, 1);
    if (inv.status === 'cancelled' && inv.cancelDate && inRange(inv.cancelDate)) push(inv, inv.cancelDate, -1);
  }
  const byDate = (a: VatRegisterRow, b: VatRegisterRow) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number);
  out.sort(byDate);
  inn.sort(byDate);
  const output = section(out);
  const input = section(inn);
  const diff = new Decimal(output.totals.vat).minus(input.totals.vat);
  const result: VatResult = diff.gt(0) ? 'payable' : diff.lt(0) ? 'refundable' : 'zero';
  return {
    year,
    month,
    from,
    to,
    output,
    input,
    outputVat: output.totals.vat,
    inputVat: input.totals.vat,
    difference: diff.toFixed(2),
    result,
  };
}
