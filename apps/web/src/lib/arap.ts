import { EntrySourceLabel, type OpenItem, type PartnerLedger } from '@sanhuu/shared';

export const arapListPath = (side: PartnerLedger): string => (side === 'receivable' ? '/arap/receivables' : '/arap/payables');

/** Мөрийн эх баримтын холбоос + нэр (байхгүй бол эх үүсвэрийн нэр) */
export function documentLink(item: Pick<OpenItem, 'document' | 'source'>): { to: string | null; label: string } {
  const d = item.document;
  if (!d) return { to: null, label: EntrySourceLabel[item.source] };
  const label = d.number ?? EntrySourceLabel[item.source];
  if (!d.id) return { to: null, label };
  if (d.type === 'sales_invoice') return { to: `/sales/invoices/${d.id}`, label };
  if (d.type === 'purchase_invoice') return { to: `/purchases/invoices/${d.id}`, label };
  if (d.type === 'cash_receipt' || d.type === 'cash_payment') return { to: `/treasury/documents/${d.id}`, label };
  return { to: null, label };
}

/** Нэмэгдүүлэх мөр уу (receivable: дебит, payable: кредит) */
export const isIncreaseItem = (i: Pick<OpenItem, 'side' | 'direction'>): boolean =>
  i.side === 'receivable' ? i.direction === 'debit' : i.direction === 'credit';
