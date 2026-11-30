import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';
import { ORG_REGNO_REGEX, PERSON_REGNO_REGEX, PartnerTypeLabel, type Partner } from '@sanhuu/shared';
import { useCurrentCompany, usePartner, usePartners } from '@/api/hooks';
import { cn } from '@/lib/cn';
import { canWriteTreasury } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { PartnerDialog, type PartnerDialogState } from './PartnerDialog';
import { Spinner } from './ui';

type Props = {
  /** Сонгосон харилцагчийн id ('' = сонгоогүй) */
  value: string;
  /** Мэдэгдэж буй нэр (бичилт, баримтаас). Байхгүй бол id-аар татна. */
  label?: string | null;
  onChange: (partner: Partner | null) => void;
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  id?: string;
  /** Хүснэгтийн навигацид: data-cell */
  dataCell?: string;
  disabled?: boolean;
  /** Жагсаалтын төгсгөлд "Шинэ харилцагч" (эрхтэй үед) */
  allowCreate?: boolean;
  /** Зөвхөн худалдан авагч / нийлүүлэгчийг хайна */
  role?: 'customer' | 'supplier';
};

/**
 * Хайлттай харилцагч сонгогч (combobox). Нэр, код, регистрээр серверээс хайна (идэвхтэй харилцагч).
 * Гар: ↑/↓, Enter сонгоно (event дээш дамжиж хүснэгтийн дараагийн нүд рүү шилжинэ), Esc хаана.
 * "Шинэ харилцагч" — бичсэн текстээр (нэр эсвэл регистр) урьдчилан бөглөсөн цонх нээж, үүсгэмэгц сонгоно.
 */
export function PartnerPicker({
  value,
  label,
  onChange,
  placeholder = 'Нэр, регистрээр хайх…',
  invalid,
  className,
  id,
  dataCell,
  disabled,
  allowCreate = true,
  role,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; bottom: number } | null>(null);
  const [dialog, setDialog] = useState<PartnerDialogState>(null);
  /** Энэ сонгогчоор сүүлд сонгосон харилцагч (нэрийг шууд харуулна) */
  const [picked, setPicked] = useState<Partner | null>(null);

  const { company } = useCurrentCompany();
  const canCreate = allowCreate && canWriteTreasury(company?.role);
  const search = useDebouncedValue((query ?? '').trim(), 200);
  const { data, isFetching } = usePartners({ search: search || undefined, isActive: 'true', role, pageSize: 20 }, { enabled: open });
  const results = open ? (data?.items ?? []) : [];

  const knownLabel = picked?.id === value ? picked.name : label || null;
  const fetched = usePartner(value && !knownLabel ? value : null);
  const selectedLabel = value ? (knownLabel ?? fetched.data?.name ?? '') : '';

  const createIndex = canCreate ? results.length : -1;
  const optionCount = results.length + (canCreate ? 1 : 0);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const r = inputRef.current?.getBoundingClientRect();
      if (r) setRect({ left: r.left, top: r.top, width: r.width, bottom: r.bottom });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (p: Partner) => {
    setPicked(p);
    onChange(p);
    setQuery(null);
    setOpen(false);
  };

  const startCreate = () => {
    const text = (query ?? '').trim();
    const upper = text.toUpperCase();
    const initial = ORG_REGNO_REGEX.test(upper)
      ? { registrationNumber: upper, type: 'organization' as const }
      : PERSON_REGNO_REGEX.test(upper)
        ? { registrationNumber: upper, type: 'individual' as const }
        : { name: text };
    setOpen(false);
    setQuery(null);
    setDialog({ mode: 'create', initial: role ? { ...initial, isCustomer: role === 'customer', isSupplier: role === 'supplier' } : initial });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) {
          setActive(0);
          setOpen(true);
        } else setActive((i) => Math.min(i + 1, Math.max(optionCount - 1, 0)));
        break;
      case 'ArrowUp':
        if (open) {
          e.preventDefault();
          setActive((i) => Math.max(i - 1, 0));
        }
        break;
      case 'Enter':
        if (open) {
          if (active === createIndex) {
            e.preventDefault();
            e.stopPropagation();
            startCreate();
          } else if (results[active]) choose(results[active]);
          else {
            e.preventDefault();
            e.stopPropagation();
          }
        }
        break;
      case 'Tab':
        if (open && query && results[active]) choose(results[active]);
        break;
      case 'Escape':
        if (open || query !== null) {
          e.stopPropagation();
          setOpen(false);
          setQuery(null);
        }
        break;
    }
  };

  const spaceBelow = rect ? window.innerHeight - rect.bottom : 0;
  const placeAbove = rect ? spaceBelow < 260 && rect.top > spaceBelow : false;

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active < optionCount ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        disabled={disabled}
        data-cell={dataCell}
        placeholder={placeholder}
        title={selectedLabel || undefined}
        value={query ?? selectedLabel}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={(e) => e.currentTarget.select()}
        onClick={() => {
          if (!open) {
            setActive(0);
            setOpen(true);
          }
        }}
        onBlur={() => {
          setOpen(false);
          if (query !== null && query.trim() === '') {
            setPicked(null);
            onChange(null);
          }
          setQuery(null);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'block h-9 w-full truncate rounded-md border bg-white px-2 text-sm text-slate-900 placeholder:text-slate-400',
          'focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none disabled:bg-slate-100',
          invalid ? 'border-red-500' : 'border-slate-300',
          className,
        )}
      />
      {open &&
        rect &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            onMouseDown={(e) => e.preventDefault()}
            style={{
              left: rect.left,
              width: Math.max(rect.width, 360),
              ...(placeAbove ? { bottom: window.innerHeight - rect.top + 2 } : { top: rect.bottom + 2 }),
            }}
            className="fixed z-[70] max-h-64 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg"
          >
            {results.length === 0 && (
              <li className="flex items-center gap-2 px-3 py-2 text-slate-500">
                {isFetching || !data ? (
                  <>
                    <Spinner className="size-4" /> Хайж байна…
                  </>
                ) : (
                  'Тохирох харилцагч олдсонгүй'
                )}
              </li>
            )}
            {results.map((p, i) => (
              <li
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={p.id === value}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(p)}
                className={cn(
                  'flex cursor-pointer items-center gap-3 px-3 py-1.5',
                  i === active ? 'bg-blue-50 text-blue-900' : 'text-slate-800',
                  p.id === value && 'font-medium',
                )}
              >
                <span className="w-16 shrink-0 font-mono text-xs text-slate-500">{p.code}</span>
                <span className="flex-1 truncate">{p.name}</span>
                <span className="shrink-0 font-mono text-xs text-slate-400">{p.registrationNumber ?? PartnerTypeLabel[p.type]}</span>
              </li>
            ))}
            {canCreate && (
              <li
                id={`${listId}-${createIndex}`}
                role="option"
                aria-selected={false}
                onMouseEnter={() => setActive(createIndex)}
                onClick={startCreate}
                className={cn(
                  'flex cursor-pointer items-center gap-2 border-t border-slate-100 px-3 py-1.5 text-blue-700',
                  active === createIndex && 'bg-blue-50',
                )}
              >
                <Plus className="size-4" />
                Шинэ харилцагч
                {query?.trim() && <span className="truncate text-slate-500">«{query.trim()}»</span>}
              </li>
            )}
          </ul>,
          document.body,
        )}
      <PartnerDialog
        state={dialog}
        onClose={() => {
          setDialog(null);
          inputRef.current?.focus();
        }}
        onSaved={(p) => {
          setPicked(p);
          onChange(p);
        }}
      />
    </>
  );
}
