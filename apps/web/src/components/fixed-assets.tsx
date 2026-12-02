import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AssetStatusLabel, type AssetCategory, type AssetStatus, type DepreciationRunStatus } from '@sanhuu/shared';
import { Badge, Select } from './ui';

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  const tone = status === 'active' ? 'green' : status === 'disposed' ? 'gray' : 'amber';
  return <Badge tone={tone}>{AssetStatusLabel[status]}</Badge>;
}

export function RunStatusBadge({ status }: { status: DepreciationRunStatus }) {
  return <Badge tone={status === 'posted' ? 'green' : 'red'}>{status === 'posted' ? 'Бодогдсон' : 'Цуцлагдсан'}</Badge>;
}

export function CategorySelect({
  categories,
  value,
  onChange,
  allowEmpty,
  emptyLabel = 'Бүгд',
  invalid,
  disabled,
  id,
  className,
}: {
  categories: AssetCategory[];
  value: string;
  onChange: (id: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  return (
    <Select id={id} value={value} invalid={invalid} disabled={disabled} className={className} onChange={(e) => onChange(e.target.value)}>
      {(allowEmpty || !value) && <option value="">{allowEmpty ? emptyLabel : 'Сонгох…'}</option>}
      {categories
        .filter((c) => c.isActive || c.id === value)
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.code} · {c.name}
          </option>
        ))}
    </Select>
  );
}

export function InfoItem({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

export function EntryLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link to={`/journal/${id}`} className="font-medium text-blue-700 hover:underline">
      {children}
    </Link>
  );
}

export const faTh = 'px-3 py-2';
export const FaHead = ({ children }: { children: ReactNode }) => (
  <thead>
    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">{children}</tr>
  </thead>
);
