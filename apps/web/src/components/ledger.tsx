import Decimal from 'decimal.js';
import { EntrySourceLabel, EntryStatusLabel, formatMoney, type EntrySource, type EntryStatus } from '@sanhuu/shared';
import { cn } from '@/lib/cn';
import { endOfMonthIso, endOfYear, startOfMonth, startOfYear, today } from '@/lib/dates';
import { Badge, Input } from './ui';

export function StatusBadge({ status }: { status: EntryStatus }) {
  const tone = status === 'posted' ? 'green' : status === 'reversed' ? 'red' : 'amber';
  return <Badge tone={tone}>{EntryStatusLabel[status]}</Badge>;
}

/** Мөнгөн дүн: "1,234.50". `blankZero` бол 0-г хоосон харуулна. Сөрөг бол улаан. */
export function Amount({
  value,
  blankZero = false,
  className,
}: {
  value: string | null | undefined;
  blankZero?: boolean;
  className?: string;
}) {
  const d = new Decimal(value || 0);
  if (blankZero && d.isZero()) return null;
  return <span className={cn('tabular-nums whitespace-nowrap', d.isNeg() && 'text-red-600', className)}>{formatMoney(d)}</span>;
}

export type DateRangeValue = { from: string; to: string };

/** Огнооны муж + хурдан сонголтууд */
export function DateRangeFields({
  value,
  onChange,
  allowEmpty = false,
}: {
  value: DateRangeValue;
  onChange: (v: DateRangeValue) => void;
  allowEmpty?: boolean;
}) {
  const t = today();
  const presets: { label: string; range: DateRangeValue }[] = [
    { label: 'Энэ сар', range: { from: startOfMonth(t), to: endOfMonthIso(t) } },
    { label: 'Энэ жил', range: { from: startOfYear(t), to: endOfYear(t) } },
  ];
  if (allowEmpty) presets.push({ label: 'Бүгд', range: { from: '', to: '' } });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-slate-700">Эхлэх огноо</span>
        <Input
          type="date"
          className="w-38"
          value={value.from}
          max={value.to || undefined}
          required={!allowEmpty}
          onChange={(e) => onChange({ ...value, from: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-slate-700">Дуусах огноо</span>
        <Input
          type="date"
          className="w-38"
          value={value.to}
          min={value.from || undefined}
          required={!allowEmpty}
          onChange={(e) => onChange({ ...value, to: e.target.value })}
        />
      </label>
      <div className="flex gap-1 pb-0.5">
        {presets.map((p) => {
          const active = p.range.from === value.from && p.range.to === value.to;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange(p.range)}
              className={cn(
                'h-8 rounded-md border px-2 text-xs font-medium',
                active ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Бичилтийн эх үүсвэр: касс, харилцах, нэхэмжлэх, эхний үлдэгдлээс үүссэнийг тэмдэглэнэ (гар бичилт энгийн) */
export function SourceBadge({ source, showManual = false }: { source: EntrySource | undefined; showManual?: boolean }) {
  if (source === 'treasury') return <Badge tone="blue">{EntrySourceLabel.treasury}</Badge>;
  if (source === 'invoicing') return <Badge tone="amber">{EntrySourceLabel.invoicing}</Badge>;
  if (source === 'inventory') return <Badge tone="blue">{EntrySourceLabel.inventory}</Badge>;
  if (source === 'fixed_assets') return <Badge tone="blue">{EntrySourceLabel.fixed_assets}</Badge>;
  if (source === 'payroll') return <Badge tone="blue">{EntrySourceLabel.payroll}</Badge>;
  if (source === 'opening') return <Badge tone="green">{EntrySourceLabel.opening}</Badge>;
  if (showManual && source === 'manual') return <Badge tone="gray">{EntrySourceLabel.manual}</Badge>;
  return null;
}
