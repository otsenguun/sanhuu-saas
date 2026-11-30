import type { AgingBucket, InvoiceKind, PaymentStatus, VatResult } from '@sanhuu/shared';
import Decimal from 'decimal.js';

// ---------------------------------------------------------------- дугаарлалт

/** БН — борлуулалтын, ХН — худалдан авалтын нэхэмжлэх */
export const INVOICE_SERIES: Record<InvoiceKind, string> = { sales: 'БН', purchase: 'ХН' };

/** "БН-2026-000001" — компани × цуврал × он тутамд завсаргүй */
export function formatInvoiceNumber(kind: InvoiceKind, year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new Error(`Invalid year: ${year}`);
  if (!Number.isInteger(seq) || seq < 1) throw new Error(`Invalid sequence: ${seq}`);
  return `${INVOICE_SERIES[kind]}-${year}-${String(seq).padStart(6, '0')}`;
}

// ---------------------------------------------------------------- хувь хэмжээ

export interface RateRow {
  rate: string;
  effectiveFrom: string;
}

/** Огноонд хүчинтэй хувь: effectiveFrom ≤ date мөрүүдээс хамгийн сүүлийнх; байхгүй бол undefined */
export function pickRate<T extends RateRow>(rows: T[], date: string): T | undefined {
  let best: T | undefined;
  for (const r of rows) {
    if (r.effectiveFrom <= date && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  }
  return best;
}

// ---------------------------------------------------------------- төлбөр, тулгалт

/** Төлбөрийн төлөв: paid ≤ 0 → unpaid, paid ≥ total → paid, бусад → partial */
export function paymentStatusOf(total: Decimal.Value, paid: Decimal.Value): PaymentStatus {
  const p = new Decimal(paid);
  if (!p.gt(0)) return 'unpaid';
  return p.gte(total) ? 'paid' : 'partial';
}

export interface AllocationCheck {
  amount: Decimal.Value;
  docAmount: Decimal.Value;
  /** Баримтын одоо байгаа (хүчинтэй) тулгалтын нийлбэр */
  docAllocated: Decimal.Value;
  invoiceTotal: Decimal.Value;
  /** Нэхэмжлэхийн одоо байгаа (хүчинтэй) тулгалтын нийлбэр */
  invoicePaid: Decimal.Value;
}

/** Тулгалтын дүнгийн хязгаар: 0 < дүн ≤ баримтын тулгагдаагүй үлдэгдэл, ≤ нэхэмжлэхийн үлдэгдэл. Алдааны жагсаалт. */
export function checkAllocation(c: AllocationCheck): string[] {
  const amount = new Decimal(c.amount);
  const docLeft = new Decimal(c.docAmount).minus(c.docAllocated);
  const invLeft = new Decimal(c.invoiceTotal).minus(c.invoicePaid);
  const errors: string[] = [];
  if (!amount.gt(0)) errors.push('Тулгах дүн 0-ээс их байна');
  if (amount.decimalPlaces() > 2) errors.push('Тулгах дүн 2 орноос илүү бутархайтай');
  if (amount.gt(docLeft)) {
    errors.push(`Тулгах дүн (${amount.toFixed(2)}) мөнгөн баримтын тулгагдаагүй үлдэгдлээс (${docLeft.toFixed(2)}) их байна`);
  }
  if (amount.gt(invLeft)) {
    errors.push(`Тулгах дүн (${amount.toFixed(2)}) нэхэмжлэхийн төлөгдөөгүй үлдэгдлээс (${invLeft.toFixed(2)}) их байна`);
  }
  return errors;
}

// ---------------------------------------------------------------- насжилт

const DAY_MS = 86_400_000;
const toUtc = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** b − a хоногоор (ISO огноо) */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

/** Хугацаа хэтэрсэн хоног: ≤ 0 current, 1–30, 31–60, 61–90, > 90 */
export function bucketFor(daysPastDue: number): AgingBucket {
  if (daysPastDue <= 0) return 'current';
  if (daysPastDue <= 30) return 'days1to30';
  if (daysPastDue <= 60) return 'days31to60';
  if (daysPastDue <= 90) return 'days61to90';
  return 'over90';
}

export const AGING_BUCKETS: AgingBucket[] = ['current', 'days1to30', 'days31to60', 'days61to90', 'over90'];

export interface AgingSource {
  partnerId: string;
  partnerName: string;
  registrationNumber: string | null;
  invoiceId: string;
  number: string;
  date: string;
  dueDate: string;
  totalAmount: string;
  /** asOf хүртэлх хүчинтэй тулгалт */
  paidAmount: string;
}

type BucketCols = Record<AgingBucket | 'total', string>;

export interface AgingRowOut extends BucketCols {
  partnerId: string;
  partnerName: string;
  registrationNumber: string | null;
  invoices: {
    invoiceId: string;
    number: string;
    date: string;
    dueDate: string;
    daysPastDue: number;
    bucket: AgingBucket;
    totalAmount: string;
    outstanding: string;
  }[];
}

const collator = new Intl.Collator('mn');

/** Харилцагчаар бүлэглэсэн насжилт. Үлдэгдэлгүй (outstanding ≤ 0) нэхэмжлэхийг орхино. */
export function buildAging(items: AgingSource[], asOf: string): { rows: AgingRowOut[]; totals: BucketCols } {
  const zero = () => Object.fromEntries([...AGING_BUCKETS, 'total'].map((k) => [k, new Decimal(0)])) as Record<AgingBucket | 'total', Decimal>;
  const byPartner = new Map<string, { head: AgingSource; sums: Record<AgingBucket | 'total', Decimal>; invoices: AgingRowOut['invoices'] }>();
  const totals = zero();
  for (const it of items) {
    const outstanding = new Decimal(it.totalAmount).minus(it.paidAmount);
    if (!outstanding.gt(0)) continue;
    const daysPastDue = daysBetween(it.dueDate, asOf);
    const bucket = bucketFor(daysPastDue);
    let g = byPartner.get(it.partnerId);
    if (!g) {
      g = { head: it, sums: zero(), invoices: [] };
      byPartner.set(it.partnerId, g);
    }
    g.sums[bucket] = g.sums[bucket].plus(outstanding);
    g.sums.total = g.sums.total.plus(outstanding);
    totals[bucket] = totals[bucket].plus(outstanding);
    totals.total = totals.total.plus(outstanding);
    g.invoices.push({
      invoiceId: it.invoiceId,
      number: it.number,
      date: it.date,
      dueDate: it.dueDate,
      daysPastDue,
      bucket,
      totalAmount: new Decimal(it.totalAmount).toFixed(2),
      outstanding: outstanding.toFixed(2),
    });
  }
  const fmtCols = (s: Record<AgingBucket | 'total', Decimal>): BucketCols =>
    Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.toFixed(2)])) as BucketCols;
  const rows = [...byPartner.values()]
    .map((g) => ({
      partnerId: g.head.partnerId,
      partnerName: g.head.partnerName,
      registrationNumber: g.head.registrationNumber,
      ...fmtCols(g.sums),
      invoices: g.invoices.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.number < b.number ? -1 : 1)),
    }))
    .sort((a, b) => collator.compare(a.partnerName, b.partnerName) || (a.partnerId < b.partnerId ? -1 : 1));
  return { rows, totals: fmtCols(totals) };
}

// ---------------------------------------------------------------- НӨАТ

/** output − input: эерэг → payable, сөрөг → refundable, 0 → zero */
export function vatResult(outputVat: Decimal.Value, inputVat: Decimal.Value): { difference: string; result: VatResult } {
  const d = new Decimal(outputVat).minus(inputVat);
  return { difference: d.toFixed(2), result: d.gt(0) ? 'payable' : d.lt(0) ? 'refundable' : 'zero' };
}

/** Сарын эхний, сүүлийн өдөр */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}
