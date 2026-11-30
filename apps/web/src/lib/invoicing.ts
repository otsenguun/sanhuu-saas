import Decimal from 'decimal.js';
import type { InvoiceKind, InvoiceStatus } from '@sanhuu/shared';

/** Нэхэмжлэхийн жагсаалтын зам */
export const invoiceListPath = (kind: InvoiceKind): string => (kind === 'sales' ? '/sales/invoices' : '/purchases/invoices');
export const invoicePath = (kind: InvoiceKind, id: string): string => `${invoiceListPath(kind)}/${id}`;


/** Нэхэмжлэхийн дугаарын угтвараас төрлийг тодорхойлно ("БН-2026-000001" → sales). Танигдахгүй бол null */
export function invoiceKindFromNumber(number: string | null | undefined): InvoiceKind | null {
  if (!number) return null;
  if (number.startsWith('БН-')) return 'sales';
  if (number.startsWith('ХН-')) return 'purchase';
  return null;
}


/** Нэхэмжлэх төлөх хугацаа хэтэрсэн эсэх (батлагдсан, үлдэгдэлтэй, төлөх хугацаа өнгөрсөн) */
export function isOverdue(inv: { status: InvoiceStatus; outstanding: string; dueDate: string }, todayIso: string): boolean {
  return inv.status === 'posted' && new Decimal(inv.outstanding).gt(0) && inv.dueDate < todayIso;
}
