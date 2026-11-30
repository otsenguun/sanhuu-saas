import {
  InvoiceStatusLabel,
  PaymentStatusLabel,
  type InvoiceStatus,
  type PaymentStatus,
} from '@sanhuu/shared';
import { Badge } from './ui';

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  const tone = status === 'posted' ? 'green' : status === 'cancelled' ? 'red' : 'amber';
  return <Badge tone={tone}>{InvoiceStatusLabel[status]}</Badge>;
}

export function PaymentStatusBadge({ status, invoiceStatus }: { status: PaymentStatus; invoiceStatus: InvoiceStatus }) {
  if (invoiceStatus !== 'posted') return null;
  const tone = status === 'paid' ? 'green' : status === 'partial' ? 'blue' : 'gray';
  return <Badge tone={tone}>{PaymentStatusLabel[status]}</Badge>;
}
