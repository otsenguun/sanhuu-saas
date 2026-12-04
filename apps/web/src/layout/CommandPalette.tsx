import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { ArrowRight, Clock, Search } from 'lucide-react';
import { useCurrentCompany } from '@/api/hooks';
import { cn } from '@/lib/cn';
import { safeStorage } from '@/lib/storage';
import { COMMAND_SECTION_LABEL, searchCommands, visibleCommands, type Command } from './commands';

const RECENT_KEY = 'sanhuu.quickSearch.recent';
const RECENT_MAX = 5;

function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(safeStorage.get(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function pushRecent(id: string): void {
  safeStorage.set(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, RECENT_MAX)));
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
const QUICK_SEARCH_SHORTCUT = isMac ? '⌘K' : 'Ctrl K';

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

type Section = { key: string; title: string; items: Command[] };

function buildSections(query: string, commands: Command[]): Section[] {
  if (query.trim()) {
    const found = searchCommands(query, commands);
    return found.length ? [{ key: 'results', title: 'Илэрц', items: found }] : [];
  }
  const byId = new Map(commands.map((c) => [c.id, c]));
  const recent = readRecent()
    .map((id) => byId.get(id))
    .filter((c): c is Command => !!c);
  const create = commands.filter((c) => c.section === 'create' && !recent.includes(c));
  const sections: Section[] = [];
  if (recent.length) sections.push({ key: 'recent', title: 'Сүүлд ашигласан', items: recent });
  if (create.length) sections.push({ key: 'create', title: COMMAND_SECTION_LABEL.create, items: create });
  return sections;
}

/** Header дээрх хайлтын товч + ⌘K / Ctrl+K / "/" товчлол */
export function QuickSearch() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
        className="flex w-full max-w-xs items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-500 hover:border-slate-300 hover:bg-white"
      >
        <Search className="size-4 shrink-0" />
        <span className="flex-1 truncate text-left">Үйлдэл хайх…</span>
        <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 font-sans text-[11px] text-slate-400 sm:inline">
          {QUICK_SEARCH_SHORTCUT}
        </kbd>
      </button>
      {open && <CommandPalette onClose={() => setOpen(false)} />}
    </>
  );
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { company } = useCurrentCompany();
  const role = company?.role;
  const commands = useMemo(() => visibleCommands(role), [role]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const sections = useMemo(() => buildSections(query, commands), [query, commands]);
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  /** Хэсэг бүрийн эхний мөрийн нийт жагсаалт дахь индекс */
  const offsets = useMemo(() => sections.map((_, si) => sections.slice(0, si).reduce((n, s) => n + s.items.length, 0)), [sections]);
  const optionId = (i: number) => `${listId}-opt-${i}`;

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => prevFocus?.focus?.();
  }, []);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    pushRecent(c.id);
    onClose();
    navigate(c.to);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const n = flat.length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      setActive((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      setActive((i) => (i - 1 + n) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(flat[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-4 pt-[12vh] print:hidden" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Үйлдэл хайх"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-4">
          <Search className="size-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={flat.length ? optionId(active) : undefined}
            aria-autocomplete="list"
            placeholder="Юу хийх вэ? (жишээ нь: касс орлого, nehemjleh, tsalin)"
            className="h-12 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="rounded border border-slate-200 px-1.5 font-sans text-[11px] text-slate-400">Esc</kbd>
        </div>

        <div ref={listRef} id={listId} role="listbox" aria-label="Илэрц" className="flex-1 overflow-y-auto py-2">
          {sections.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              {query.trim() ? `«${query.trim()}» гэсэн үйлдэл олдсонгүй` : 'Хайх үгээ бичнэ үү'}
            </div>
          )}
          {sections.map((s, si) => (
            <div key={s.key} role="group" aria-label={s.title} className="mb-1">
              <div className="px-4 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{s.title}</div>
              {s.items.map((c, j) => {
                const i = (offsets[si] ?? 0) + j;
                const isActive = i === active;
                const Icon = s.key === 'recent' ? Clock : (c.icon ?? ArrowRight);
                return (
                  <div
                    key={`${s.key}:${c.id}`}
                    id={optionId(i)}
                    data-index={i}
                    role="option"
                    aria-selected={isActive}
                    onMouseMove={() => !isActive && setActive(i)}
                    onClick={() => run(c)}
                    className={cn('mx-2 flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2', isActive ? 'bg-blue-50' : 'hover:bg-slate-50')}
                  >
                    <Icon className={cn('size-4 shrink-0', isActive ? 'text-blue-700' : 'text-slate-400')} />
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate text-sm', isActive ? 'font-medium text-blue-800' : 'text-slate-800')}>
                        {c.section === 'create' && <span className="text-slate-500">Шинэ: </span>}
                        {c.label}
                      </div>
                      {c.context && <div className="truncate text-xs text-slate-500">{c.context}</div>}
                    </div>
                    {s.key === 'results' && (
                      <span className="shrink-0 text-[11px] text-slate-400">{COMMAND_SECTION_LABEL[c.section]}</span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-4 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <span>↑↓ сонгох</span>
          <span>Enter нээх</span>
          <span>Esc хаах</span>
          <span className="ml-auto">Галигаар бичсэн ч олдоно</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
