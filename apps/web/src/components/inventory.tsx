import { useMemo, useState } from 'react';
import {
  InventoryDocumentStatusLabel,
  InventoryDocumentTypeLabel,
  type InventoryDocumentStatus,
  type InventoryDocumentType,
  type Item,
  type Warehouse,
} from '@sanhuu/shared';
import { cn } from '@/lib/cn';
import { formatQty } from '@/lib/inventory';
import { Badge, Input, Select } from './ui';

export function InvStatusBadge({ status }: { status: InventoryDocumentStatus }) {
  const tone = status === 'posted' ? 'green' : status === 'cancelled' ? 'red' : 'amber';
  return <Badge tone={tone}>{InventoryDocumentStatusLabel[status]}</Badge>;
}

const typeTone: Record<InventoryDocumentType, 'green' | 'red' | 'blue' | 'amber'> = {
  receipt: 'green',
  issue: 'red',
  transfer: 'blue',
  adjustment: 'amber',
};

export function InvTypeBadge({ type }: { type: InventoryDocumentType }) {
  return <Badge tone={typeTone[type]}>{InventoryDocumentTypeLabel[type]}</Badge>;
}

/** Тоо хэмжээ: 4 хүртэл орон, сөрөг бол улаан */
export function Qty({ value, className }: { value: string | null | undefined; className?: string }) {
  if (value === null || value === undefined || value === '') return null;
  return <span className={cn('tabular-nums whitespace-nowrap', Number(value) < 0 && 'text-red-600', className)}>{formatQty(value)}</span>;
}

export function WarehouseSelect({
  warehouses,
  value,
  onChange,
  allowEmpty,
  emptyLabel = 'Бүгд',
  invalid,
  className,
  id,
  disabled,
}: {
  warehouses: Warehouse[];
  value: string;
  onChange: (id: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  invalid?: boolean;
  className?: string;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <Select id={id} value={value} invalid={invalid} disabled={disabled} className={className} onChange={(e) => onChange(e.target.value)}>
      {(allowEmpty || !value) && <option value="">{allowEmpty ? emptyLabel : 'Сонгох…'}</option>}
      {warehouses
        .filter((w) => w.isActive || w.id === value)
        .map((w) => (
          <option key={w.id} value={w.id}>
            {w.code} · {w.name}
          </option>
        ))}
    </Select>
  );
}

const itemLabel = (i: Pick<Item, 'code' | 'name'>) => `${i.code} · ${i.name}`;

/** Хайлттай бараа сонгогч (өгөгдсөн жагсаалтаас). Код, нэр, баркодоор хайна. */
export function ItemPicker({
  items,
  value,
  onChange,
  invalid,
  placeholder = 'Код эсвэл нэрээр хайх…',
  className,
  id,
}: {
  items: Item[];
  value: string;
  onChange: (itemId: string) => void;
  invalid?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const selected = items.find((i) => i.id === value);
  const results = useMemo(() => {
    const q = (query ?? '').trim().toLowerCase();
    const list = q ? items.filter((i) => [i.code, i.name, i.barcode ?? ''].some((s) => s.toLowerCase().includes(q))) : items;
    return list.slice(0, 30);
  }, [items, query]);

  const choose = (i: Item) => {
    onChange(i.id);
    setQuery(null);
    setOpen(false);
  };

  return (
    <div className={cn('relative', className)}>
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        autoComplete="off"
        invalid={invalid}
        placeholder={placeholder}
        value={query ?? (selected ? itemLabel(selected) : '')}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          // mousedown дээр сонголт хийгдэнэ
          setOpen(false);
          setQuery(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && open && results[0]) {
            e.preventDefault();
            choose(results[0]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && (
        <ul className="absolute z-30 mt-1 max-h-60 w-full min-w-64 overflow-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-slate-500">Бараа олдсонгүй</li>
          ) : (
            results.map((i) => (
              <li
                key={i.id}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(i);
                }}
                className="flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 hover:bg-blue-50"
              >
                <span className="truncate">
                  <span className="font-mono text-xs text-slate-500">{i.code}</span> {i.name}
                </span>
                <span className="shrink-0 text-xs text-slate-400">
                  {formatQty(i.quantityOnHand)} {i.unit}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

export function OpeningBadge() {
  return <Badge tone="blue">Эхний үлдэгдэл</Badge>;
}
