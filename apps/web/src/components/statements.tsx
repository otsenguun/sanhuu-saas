import type { ReactNode } from 'react';
import { Link } from 'react-router';
import Decimal from 'decimal.js';
import { CircleCheck, CircleExclamationPoint, Link2 } from 'lucide-react';
import { AccountTypeLabel, UnmappedAccountsLabel, formatMoney, type StatementRow, type UnmappedAccount } from '@sanhuu/shared';
import { cn } from '@/lib/cn';
import { Amount } from './ledger';
import { Badge } from './ui';

export const MAPPING_PATH = '/reports/statement-mapping';

const isZeroLine = (r: StatementRow) =>
  r.kind === 'line' && new Decimal(r.current ?? 0).isZero() && new Decimal(r.comparative ?? 0).isZero();

/** Тайлангийн хүснэгт: гарчиг мөр дүнгүй, дэд дүн тод, нийт дүн тод + хүрээтэй. Тоо гүйлгээ балансын адил форматтай. */
export function StatementTable({
  rows,
  currentLabel,
  comparativeLabel,
  hideZero = false,
}: {
  rows: StatementRow[];
  currentLabel: ReactNode;
  comparativeLabel: ReactNode;
  hideZero?: boolean;
}) {
  const visible = hideZero ? rows.filter((r) => !isZeroLine(r)) : rows;
  return (
    <table className="w-full text-sm print:text-[11px]">
      <thead className="text-xs font-medium text-slate-600">
        <tr className="border-b border-slate-300 bg-slate-50">
          <th className="w-24 border-r border-slate-200 px-2 py-1.5 text-left align-bottom">Мөр</th>
          <th className="border-r border-slate-200 px-2 py-1.5 text-left align-bottom">Үзүүлэлт</th>
          <th className="w-44 border-r border-slate-200 px-2 py-1.5 text-right align-bottom">{currentLabel}</th>
          <th className="w-44 px-2 py-1.5 text-right align-bottom">{comparativeLabel}</th>
        </tr>
      </thead>
      <tbody>
        {visible.map((r) => (
          <tr
            key={r.code}
            className={cn(
              'border-b border-slate-100',
              r.kind === 'header' && 'bg-slate-50/70 font-semibold text-slate-900',
              r.kind === 'subtotal' && 'font-semibold text-slate-900',
              r.kind === 'total' && 'border-y-2 border-slate-400 bg-slate-100 font-bold text-slate-900',
            )}
          >
            <td className="border-r border-slate-100 px-2 py-1 font-mono text-xs whitespace-nowrap text-slate-500">{r.ref}</td>
            <td className="border-r border-slate-100 px-2 py-1">
              <span className="block" style={{ paddingLeft: r.level * 16 }}>
                {r.name}
              </span>
            </td>
            <td className="border-r border-slate-100 px-2 py-1 text-right">
              {r.current !== null && <Amount value={r.current} blankZero={r.kind === 'line'} />}
            </td>
            <td className="px-2 py-1 text-right">
              {r.comparative !== null && <Amount value={r.comparative} blankZero={r.kind === 'line'} />}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Хоёр баганын толгой: шошго + огноо */
export function ColumnLabel({ label, sub }: { label: string; sub: string }) {
  return (
    <span className="flex flex-col items-end leading-tight">
      <span>{label}</span>
      <span className="font-normal text-slate-500">{sub}</span>
    </span>
  );
}

/** СБТ: хөрөнгө = өр төлбөр + эздийн өмч эсэх */
export function BalancedIndicator({ balanced, difference }: { balanced: boolean; difference: { current: string; comparative: string } }) {
  if (balanced)
    return (
      <Badge tone="green">
        <CircleCheck className="size-3.5" aria-hidden /> Тэнцсэн
      </Badge>
    );
  return (
    <Badge tone="red" className="font-semibold">
      <CircleExclamationPoint className="size-3.5" aria-hidden />
      Тэнцээгүй · зөрүү {formatMoney(difference.current)} / {formatMoney(difference.comparative)}
    </Badge>
  );
}

/** Тайланд ороогүй (мөрд холбогдоогүй) дансны анхааруулга + холбоос тохируулах хуудас руу */
export function UnmappedWarning({ items, canFix }: { items: UnmappedAccount[]; canFix?: boolean }) {
  if (items.length === 0) return null;
  return (
    <div role="alert" className="m-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium">
          <CircleExclamationPoint className="size-4 shrink-0" aria-hidden />
          {UnmappedAccountsLabel}: {items.length}
        </div>
        <Link
          to={`${MAPPING_PATH}?unmapped=1`}
          className="inline-flex items-center gap-1 text-xs font-medium underline hover:no-underline print:hidden"
        >
          <Link2 className="size-3.5" aria-hidden />
          {canFix === false ? 'Дансны тайлангийн мөр харах' : 'Дансны тайлангийн мөр тохируулах'}
        </Link>
      </div>
      <table className="mt-2 w-full text-xs">
        <thead>
          <tr className="text-left text-amber-800/80">
            <th className="w-20 py-0.5 pr-2 font-medium">Код</th>
            <th className="py-0.5 pr-2 font-medium">Данс</th>
            <th className="w-28 py-0.5 pr-2 font-medium">Төрөл</th>
            <th className="w-36 py-0.5 pr-2 text-right font-medium">Тайлант (Дт−Кт)</th>
            <th className="w-36 py-0.5 text-right font-medium">Харьцуулах (Дт−Кт)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.accountId} className="border-t border-amber-200/70">
              <td className="py-0.5 pr-2 font-mono">{a.code}</td>
              <td className="py-0.5 pr-2">
                {a.name}
                {a.lineCode && <span className="ml-1 text-amber-700">(мөр «{a.lineCode}» тодорхойлолтод алга)</span>}
              </td>
              <td className="py-0.5 pr-2">{AccountTypeLabel[a.type]}</td>
              <td className="py-0.5 pr-2 text-right">
                <Amount value={a.current} />
              </td>
              <td className="py-0.5 text-right">
                <Amount value={a.comparative} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Хэвлэх үеийн гарчиг */
export function PrintTitle({ company, title, subtitle }: { company?: string; title: string; subtitle: ReactNode }) {
  return (
    <div className="mb-3 hidden text-center print:block">
      <div className="text-sm">{company}</div>
      <h1 className="text-lg font-bold uppercase">{title}</h1>
      <div className="text-sm">{subtitle}</div>
      <div className="mt-1 text-right text-[10px]">(төгрөгөөр)</div>
    </div>
  );
}
