import { ReceiptStatusLabel, type Receipt, type ReceiptStatus } from '@sanhuu/shared';
import { Badge } from './ui';

export function ReceiptStatusBadge({ status }: { status: ReceiptStatus }) {
  const tone = status === 'issued' ? 'green' : status === 'failed' ? 'red' : status === 'returned' ? 'gray' : 'amber';
  return <Badge tone={tone}>{ReceiptStatusLabel[status]}</Badge>;
}

/** QR өгөгдлийг текстээр харуулна (QR сан суулгаагүй) */
export function ReceiptIdentifiers({ receipt }: { receipt: Pick<Receipt, 'ddtd' | 'lottery' | 'qrData'> }) {
  const item = (label: string, value: string | null) => (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-mono text-xs break-all text-slate-900">{value || <span className="font-sans text-slate-400">—</span>}</dd>
    </div>
  );
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {item('ДДТД', receipt.ddtd)}
      {item('Сугалааны дугаар', receipt.lottery)}
      <div className="sm:col-span-2">{item('QR өгөгдөл', receipt.qrData)}</div>
    </dl>
  );
}
