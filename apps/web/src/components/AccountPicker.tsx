import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AccountTypeLabel, type Account } from '@sanhuu/shared';
import { cn } from '@/lib/cn';
import { accountLabel, searchAccounts } from '@/lib/account-tree';

type Props = {
  /** Сонгож болох дансууд */
  options: Account[];
  /** Нэр харуулахад (сонгосон данс options-д байхгүй байж болно, жишээ нь идэвхгүй болсон) */
  allAccounts?: Account[];
  value: string;
  onChange: (accountId: string) => void;
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  id?: string;
  /** Хүснэгтийн навигацид: data-cell гэх мэт */
  dataCell?: string;
  autoFocus?: boolean;
  disabled?: boolean;
};

/**
 * Хайлттай данс сонгогч (combobox). Код эсвэл нэрээр хайна.
 * Гар: ↑/↓ сонголт, Enter сонгоно (дараа нь event дээш дамжиж хүснэгт дараагийн нүд рүү шилжүүлнэ), Esc хаана.
 */
export function AccountPicker({
  options,
  allAccounts,
  value,
  onChange,
  placeholder = 'Код эсвэл нэрээр хайх…',
  invalid,
  className,
  id,
  dataCell,
  autoFocus,
  disabled,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; bottom: number } | null>(null);

  const selected = useMemo(
    () => options.find((a) => a.id === value) ?? allAccounts?.find((a) => a.id === value),
    [options, allAccounts, value],
  );
  const results = useMemo(() => (open ? searchAccounts(options, query ?? '') : []), [open, options, query]);

  // Dropdown-ийн байрлал (portal, fixed)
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

  /** Жагсаалтыг нээж, одоо сонгогдсон дансыг тодруулна */
  const openList = () => {
    const idx = searchAccounts(options, '').findIndex((a) => a.id === value);
    setActive(Math.max(idx, 0));
    setOpen(true);
  };

  const choose = (a: Account) => {
    onChange(a.id);
    setQuery(null);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) openList();
        else setActive((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
        break;
      case 'ArrowUp':
        if (open) {
          e.preventDefault();
          setActive((i) => Math.max(i - 1, 0));
        }
        break;
      case 'Enter':
        if (open) {
          const a = results[active];
          if (a) choose(a);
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
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        data-cell={dataCell}
        placeholder={placeholder}
        title={selected ? accountLabel(selected) : undefined}
        value={query ?? accountLabel(selected)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={(e) => e.currentTarget.select()}
        onClick={() => {
          if (!open) openList();
        }}
        onBlur={() => {
          setOpen(false);
          if (query !== null && query.trim() === '') onChange('');
          setQuery(null);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'block w-full truncate rounded-md border bg-white px-2 text-sm text-slate-900 placeholder:text-slate-400',
          'focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none disabled:bg-slate-100',
          invalid ? 'border-red-500' : 'border-slate-300',
          selected && !selected.isActive && 'text-slate-500 line-through',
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
              width: Math.max(rect.width, 380),
              ...(placeAbove ? { bottom: window.innerHeight - rect.top + 2 } : { top: rect.bottom + 2 }),
            }}
            className="fixed z-[70] max-h-64 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg"
          >
            {results.length === 0 ? (
              <li className="px-3 py-2 text-slate-500">Тохирох данс олдсонгүй</li>
            ) : (
              results.map((a, i) => (
                <li
                  key={a.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={a.id === value}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(a)}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 px-3 py-1.5',
                    i === active ? 'bg-blue-50 text-blue-900' : 'text-slate-800',
                    a.id === value && 'font-medium',
                  )}
                >
                  <span className="w-14 shrink-0 font-mono text-xs text-slate-500">{a.code}</span>
                  <span className="flex-1 truncate">{a.name}</span>
                  <span className="shrink-0 text-xs text-slate-400">{AccountTypeLabel[a.type]}</span>
                </li>
              ))
            )}
          </ul>,
          document.body,
        )}
    </>
  );
}
