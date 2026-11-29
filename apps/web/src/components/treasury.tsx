import { ArrowDownLeft, ArrowUpRight, Banknote, Landmark } from 'lucide-react';
import {
  CashBankKindLabel,
  CashDocStatusLabel,
  CashDocTypeLabel,
  type CashBankKind,
  type CashDocStatus,
  type CashDocType,
} from '@sanhuu/shared';
import { Badge } from './ui';

export function CashDocStatusBadge({ status }: { status: CashDocStatus }) {
  const tone = status === 'posted' ? 'green' : status === 'cancelled' ? 'red' : 'amber';
  return <Badge tone={tone}>{CashDocStatusLabel[status]}</Badge>;
}

export function CashDocTypeBadge({ type }: { type: CashDocType }) {
  return type === 'receipt' ? (
    <Badge tone="green">
      <ArrowDownLeft className="size-3" /> {CashDocTypeLabel.receipt}
    </Badge>
  ) : (
    <Badge tone="red">
      <ArrowUpRight className="size-3" /> {CashDocTypeLabel.payment}
    </Badge>
  );
}

export function CashKindBadge({ kind }: { kind: CashBankKind }) {
  return kind === 'cash' ? (
    <Badge tone="amber">
      <Banknote className="size-3" /> {CashBankKindLabel.cash}
    </Badge>
  ) : (
    <Badge tone="blue">
      <Landmark className="size-3" /> {CashBankKindLabel.bank}
    </Badge>
  );
}
