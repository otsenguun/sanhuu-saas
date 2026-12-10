import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type KeyboardEvent, type RefObject, type SetStateAction } from 'react';
import { CircleCheck, CircleExclamationPoint, Plus, Trash } from 'lucide-react';
import Decimal from 'decimal.js';
import { formatMoney, type Account, type CurrencyCode } from '@sanhuu/shared';
import { AccountPicker } from '@/components/AccountPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Amount } from '@/components/ledger';
import { Button, Card } from '@/components/ui';
import { isPostableAccount } from '@/lib/account-tree';
import { cn } from '@/lib/cn';
import { balancingAmount, emptyLine, isBlankLine, type DraftLine, type LinesValidation } from '@/lib/journal-lines';
import { parseMoneyInput } from '@/lib/money-input';

/** Iteration 11: валютын дансны мөрийн валютын дүн + төгрөгийн дүнгээс гарах ханш */
function CurrencyAmountCell({
  line,
  currency,
  row,
  onChange,
}: {
  line: DraftLine;
  currency: CurrencyCode;
  row: number;
  onChange: (v: string) => void;
}) {
  const cur = parseMoneyInput(line.amountCurrency);
  const mnt = parseMoneyInput(line.debit).plus(parseMoneyInput(line.credit));
  const rate = cur.gt(0) && mnt.gt(0) ? mnt.div(cur).toDecimalPlaces(4).toNumber().toLocaleString('mn-MN', { maximumFractionDigits: 4 }) : null;
  return (
    <div className="mt-1 flex items-center gap-1.5">
      <span className="rounded bg-amber-50 px-1.5 text-[11px] font-medium text-amber-800">{currency}</span>
      <MoneyInput
        aria-label={`${row + 1}-р мөрийн ${currency} дүн`}
        value={line.amountCurrency}
        onValueChange={onChange}
        className="h-7 w-28 rounded border border-slate-300 px-2 text-right text-xs tabular-nums"
        placeholder="0.00"
      />
      {rate && <span className="text-[11px] text-slate-500">ханш {rate}</span>}
    </div>
  );
}

const COLS = 5; // 0: данс, 1: дебит, 2: кредит, 3: харилцагч, 4: тайлбар

/**
 * Журналын мөр засварлагч (данс, харилцагч, дебит/кредит, нийт, тэнцэл).
 * Гар бичилтийн форм болон давтагдах бичилтийн форм хоёр хоёулаа ашиглана.
 * `showCurrency=false` үед валютын баганыг харуулахгүй.
 */
export function JournalLinesEditor({
  accounts,
  lines,
  setLines,
  validation,
  descriptionPlaceholder,
  gridRef,
  showCurrency = true,
}: {
  accounts: Account[];
  lines: DraftLine[];
  setLines: Dispatch<SetStateAction<DraftLine[]>>;
  validation: LinesValidation;
  descriptionPlaceholder?: string;
  /** Толгойн талбараас эхний нүд рүү focus хийхэд ашиглана */
  gridRef?: RefObject<HTMLTableSectionElement | null>;
  showCurrency?: boolean;
}) {
  const [touchedRows, setTouchedRows] = useState<Set<string>>(new Set());
  const ownRef = useRef<HTMLTableSectionElement>(null);
  const tbodyRef = gridRef ?? ownRef;
  const pendingFocus = useRef<{ row: number; col: number } | null>(null);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const options = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const currencyOf = useCallback((id: string) => (showCurrency ? (byId.get(id)?.currency ?? null) : null), [byId, showCurrency]);
  const { totals } = validation;
  const diff = new Decimal(totals.difference);

  // Шинэ мөр нэмсний дараа focus
  useEffect(() => {
    const p = pendingFocus.current;
    if (!p) return;
    pendingFocus.current = null;
    tbodyRef.current?.querySelector<HTMLElement>(`[data-cell="${p.row}:${p.col}"]`)?.focus();
  }, [lines, tbodyRef]);

  const focusCell = (row: number, col: number) => {
    tbodyRef.current?.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`)?.focus();
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const addLine = (focus = true) => {
    setLines((prev) => {
      const bal = balancingAmount(prev.filter((l) => !isBlankLine(l)));
      const line = emptyLine(!bal ? {} : bal.side === 'debit' ? { debit: bal.amount } : { credit: bal.amount });
      if (focus) pendingFocus.current = { row: prev.length, col: 0 };
      return [...prev, line];
    });
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 2 ? prev.filter((l) => l.key !== key) : prev.map((l) => (l.key === key ? emptyLine({ key }) : l))));
  };

  const onGridKeyDown = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const cell = (e.target as HTMLElement).dataset.cell;
    if (!cell) return;
    e.preventDefault();
    const [row, col] = cell.split(':').map(Number);
    if (e.shiftKey) {
      if (col > 0) focusCell(row, col - 1);
      else if (row > 0) focusCell(row - 1, COLS - 1);
      return;
    }
    if (col === 1) {
      // Дебит бөглөсөн бол кредитийг алгасна
      const line = lines[row];
      focusCell(row, line && !parseMoneyInput(line.debit).isZero() ? 3 : 2);
    } else if (col < COLS - 1) {
      focusCell(row, col + 1);
    } else if (row < lines.length - 1) {
      focusCell(row + 1, 0);
    } else {
      addLine(true);
    }
  };

  const markRowTouched = (key: string) =>
    setTouchedRows((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));

  return (
    <Card className="mt-4">
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col className="w-10" />
          <col />
          <col className="w-36" />
          <col className="w-36" />
          <col className="w-[19%]" />
          <col className="w-[19%]" />
          <col className="w-10" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
            <th className="px-2 py-2 text-center">№</th>
            <th className="px-2 py-2">Данс</th>
            <th className="px-2 py-2 text-right">Дебит</th>
            <th className="px-2 py-2 text-right">Кредит</th>
            <th className="px-2 py-2">Харилцагч</th>
            <th className="px-2 py-2">Мөрийн тайлбар</th>
            <th />
          </tr>
        </thead>
        <tbody ref={tbodyRef} onKeyDown={onGridKeyDown} className="divide-y divide-slate-100">
          {lines.map((line, row) => {
            const err = touchedRows.has(line.key) && !isBlankLine(line) ? validation.lineErrors[line.key] : undefined;
            const cellCls = 'h-8 w-full rounded border px-2 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none';
            return (
              <tr
                key={line.key}
                className={cn('align-top', err && 'bg-red-50/40')}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) markRowTouched(line.key);
                }}
              >
                <td className="px-2 py-1.5 text-center text-xs text-slate-400 tabular-nums">
                  <div className="leading-8">{row + 1}</div>
                </td>
                <td className="px-2 py-1.5">
                  <AccountPicker
                    options={options}
                    allAccounts={accounts}
                    value={line.accountId}
                    onChange={(accountId) => updateLine(line.key, { accountId })}
                    dataCell={`${row}:0`}
                    invalid={!!err && (!line.accountId || !isPostableAccount(byId.get(line.accountId)))}
                    className="h-8"
                  />
                  {currencyOf(line.accountId) && (
                    <CurrencyAmountCell line={line} currency={currencyOf(line.accountId)!} row={row} onChange={(v) => updateLine(line.key, { amountCurrency: v })} />
                  )}
                  {err && <div className="mt-0.5 text-xs text-red-600">{err}</div>}
                </td>
                <td className="px-2 py-1.5">
                  <MoneyInput
                    data-cell={`${row}:1`}
                    aria-label={`${row + 1}-р мөрийн дебит`}
                    value={line.debit}
                    onValueChange={(v) =>
                      updateLine(line.key, { debit: v, ...(v && !parseMoneyInput(v).isZero() ? { credit: '' } : {}) })
                    }
                    className={cn(cellCls, 'border-slate-300')}
                    placeholder="0.00"
                  />
                </td>
                <td className="px-2 py-1.5">
                  <MoneyInput
                    data-cell={`${row}:2`}
                    aria-label={`${row + 1}-р мөрийн кредит`}
                    value={line.credit}
                    onValueChange={(v) =>
                      updateLine(line.key, { credit: v, ...(v && !parseMoneyInput(v).isZero() ? { debit: '' } : {}) })
                    }
                    className={cn(cellCls, 'border-slate-300')}
                    placeholder="0.00"
                  />
                </td>
                <td className="px-2 py-1.5">
                  <PartnerPicker
                    dataCell={`${row}:3`}
                    value={line.partnerId}
                    label={line.partnerName || null}
                    onChange={(p) => updateLine(line.key, { partnerId: p?.id ?? '', partnerName: p?.name ?? '' })}
                    placeholder="Сонголттой"
                    className="h-8"
                  />
                </td>
                <td className="px-2 py-1.5">
                  <input
                    data-cell={`${row}:4`}
                    aria-label={`${row + 1}-р мөрийн тайлбар`}
                    value={line.description}
                    maxLength={500}
                    onChange={(e) => updateLine(line.key, { description: e.target.value })}
                    className={cn(cellCls, 'border-slate-300')}
                    placeholder={descriptionPlaceholder || 'Тайлбар'}
                  />
                </td>
                <td className="px-1 py-1.5 text-center">
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => removeLine(line.key)}
                    className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Мөр устгах"
                    aria-label={`${row + 1}-р мөр устгах`}
                  >
                    <Trash className="size-4" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
            <td />
            <td className="px-2 py-2 text-right text-xs text-slate-600">Нийт</td>
            <td className="px-4 py-2 text-right">
              <Amount value={totals.totalDebit} />
            </td>
            <td className="px-4 py-2 text-right">
              <Amount value={totals.totalCredit} />
            </td>
            <td className="px-2 py-2" colSpan={3}>
              {diff.isZero() ? (
                new Decimal(totals.totalDebit).gt(0) ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CircleCheck className="size-4" /> Тэнцсэн
                  </span>
                ) : (
                  <span className="text-xs font-normal text-slate-400">Дүн оруулна уу</span>
                )
              ) : (
                <span className="inline-flex items-center gap-1 text-red-600">
                  <CircleExclamationPoint className="size-4" />
                  Зөрүү: <span className="tabular-nums">{formatMoney(diff.abs())}</span>
                  <span className="text-xs font-normal">({diff.gt(0) ? 'Дт илүү' : 'Кт илүү'})</span>
                </span>
              )}
            </td>
          </tr>
        </tfoot>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2">
        <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => addLine(true)}>
          Мөр нэмэх
        </Button>
        <span className="text-xs text-slate-400">
          Enter — дараагийн нүд · Shift+Enter — өмнөх нүд · Сүүлийн нүдэнд Enter дарвал шинэ мөр (зөрүүг автоматаар бөглөнө)
        </span>
      </div>
    </Card>
  );
}
