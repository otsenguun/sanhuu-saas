import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { ArrowLeft, CircleCheck, CircleExclamationPoint, Plus, Save, Send, Trash } from 'lucide-react';
import Decimal from 'decimal.js';
import { JournalEntryInput, formatMoney, type Account, type CurrencyCode, type JournalEntry } from '@sanhuu/shared';
import { useAccounts, useJournalEntry, usePeriods, usePostJournalEntry, useSaveJournalEntry } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Amount } from '@/components/ledger';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, InfoAlert, Input, LinkButton, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { cn } from '@/lib/cn';
import { currentYear, isValidIsoDate, monthName, today } from '@/lib/dates';
import {
  balancingAmount,
  emptyLine,
  isBlankLine,
  toJournalLineInputs,
  validateLines,
  type DraftLine,
} from '@/lib/journal-lines';
import { parseMoneyInput } from '@/lib/money-input';

/** Хуудас: /journal/new эсвэл /journal/:id/edit */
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

export function JournalEntryFormPage() {
  const { id } = useParams();
  const entryQ = useJournalEntry(id);
  const accountsQ = useAccounts();

  if (accountsQ.isLoading || (id && entryQ.isLoading)) return <PageLoader />;
  if (accountsQ.error) return <ErrorAlert error={accountsQ.error} onRetry={() => void accountsQ.refetch()} />;
  if (id && entryQ.error) return <ErrorAlert error={entryQ.error} onRetry={() => void entryQ.refetch()} />;

  const entry = id ? (entryQ.data ?? null) : null;
  if (entry && entry.status !== 'draft') {
    return (
      <div className="max-w-2xl space-y-3">
        <InfoAlert tone="amber">Батлагдсан бичилтийг засах боломжгүй. Алдаатай бол буцаалт (сторно) хийнэ үү.</InfoAlert>
        <LinkButton to={`/journal/${entry.id}`} icon={<ArrowLeft className="size-4" />}>
          Бичилт рүү буцах
        </LinkButton>
      </div>
    );
  }
  return <JournalEntryForm key={entry?.id ?? 'new'} entry={entry} accounts={accountsQ.data ?? []} />;
}

const COLS = 5; // 0: данс, 1: дебит, 2: кредит, 3: харилцагч, 4: тайлбар

function linesFromEntry(entry: JournalEntry | null): DraftLine[] {
  if (!entry) return [emptyLine(), emptyLine()];
  const lines = entry.lines
    .slice()
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((l) =>
      emptyLine({
        accountId: l.accountId,
        debit: new Decimal(l.debit).isZero() ? '' : new Decimal(l.debit).toFixed(2),
        credit: new Decimal(l.credit).isZero() ? '' : new Decimal(l.credit).toFixed(2),
        description: l.description ?? '',
        partnerId: l.partnerId ?? '',
        partnerName: l.partnerName ?? '',
        amountCurrency: l.amountCurrency && !new Decimal(l.amountCurrency).isZero() ? new Decimal(l.amountCurrency).toFixed(2) : '',
      }),
    );
  return lines.length >= 2 ? lines : [...lines, emptyLine()];
}

const snapshot = (date: string, description: string, reference: string, lines: DraftLine[]) =>
  JSON.stringify({
    date,
    description: description.trim(),
    reference: reference.trim(),
    lines: lines.filter((l) => !isBlankLine(l)).map((l) => [l.accountId, parseMoneyInput(l.debit).toFixed(2), parseMoneyInput(l.credit).toFixed(2), l.description.trim(), l.partnerId]),
  });

function JournalEntryForm({ entry, accounts }: { entry: JournalEntry | null; accounts: Account[] }) {
  const navigate = useNavigate();
  const toast = useToast();
  const saveMutation = useSaveJournalEntry();
  const postMutation = usePostJournalEntry();

  const [date, setDate] = useState(entry?.date ?? today());
  const [description, setDescription] = useState(entry?.description ?? '');
  const [reference, setReference] = useState(entry?.reference ?? '');
  const [lines, setLines] = useState<DraftLine[]>(() => linesFromEntry(entry));
  const [touchedRows, setTouchedRows] = useState<Set<string>>(new Set());
  const [headerTouched, setHeaderTouched] = useState({ date: false, description: false });
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [initialSnapshot] = useState(() => snapshot(date, description, reference, lines));

  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const pendingFocus = useRef<{ row: number; col: number } | null>(null);
  const allowLeave = useRef(false);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const options = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const currencyOf = useCallback((id: string) => byId.get(id)?.currency ?? null, [byId]);
  const validation = useMemo(
    () => validateLines(lines, (id) => isPostableAccount(byId.get(id)), currencyOf),
    [lines, byId, currencyOf],
  );
  const { totals } = validation;
  const diff = new Decimal(totals.difference);

  // Толгойн шалгалт
  const dateError = !isValidIsoDate(date) ? 'Огноо буруу байна' : null;
  const descriptionError = !description.trim()
    ? 'Гүйлгээний утга оруулна уу'
    : description.length > 500
      ? 'Хамгийн ихдээ 500 тэмдэгт'
      : null;
  const referenceError = reference.length > 100 ? 'Хамгийн ихдээ 100 тэмдэгт' : null;
  const headerValid = !dateError && !descriptionError && !referenceError;
  const canSubmit = headerValid && validation.canSubmit;
  const pending = saveMutation.isPending || postMutation.isPending;

  // Хаагдсан үе анхааруулга
  const year = isValidIsoDate(date) ? Number(date.slice(0, 4)) : currentYear();
  const periodsQ = usePeriods(year);
  const period = isValidIsoDate(date) ? periodsQ.data?.find((p) => p.startDate <= date && date <= p.endDate) : undefined;
  const periodMissing = isValidIsoDate(date) && periodsQ.isSuccess && !period;

  const dirty = snapshot(date, description, reference, lines) !== initialSnapshot;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // Шинэ мөр нэмсний дараа focus
  useEffect(() => {
    const p = pendingFocus.current;
    if (!p) return;
    pendingFocus.current = null;
    tbodyRef.current?.querySelector<HTMLElement>(`[data-cell="${p.row}:${p.col}"]`)?.focus();
  }, [lines]);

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

  const buildInput = (): JournalEntryInput => ({
    date,
    description: description.trim(),
    ...(reference.trim() ? { reference: reference.trim() } : {}),
    lines: toJournalLineInputs(lines, currencyOf),
  });

  const submit = async (andPost: boolean) => {
    setSubmitError(null);
    const input = buildInput();
    const parsed = JournalEntryInput.safeParse(input);
    if (!parsed.success) {
      setSubmitError([...new Set(parsed.error.issues.map((i) => i.message))].join('\n'));
      return;
    }
    let saved: JournalEntry;
    try {
      saved = await saveMutation.mutateAsync({ id: entry?.id, input: parsed.data });
    } catch (e) {
      setSubmitError(e);
      setConfirmPost(false);
      return;
    }
    allowLeave.current = true;
    if (andPost) {
      try {
        const posted = await postMutation.mutateAsync(saved.id);
        toast.success(`Бичилт батлагдлаа: ${posted.number ?? ''}`);
      } catch (e) {
        toast.error(`Ноорог хадгалагдсан боловч батлах үед алдаа гарлаа:\n${errorMessage(e)}`);
      }
    } else {
      toast.success(entry ? 'Ноорог шинэчлэгдлээ' : 'Ноорог хадгалагдлаа');
    }
    setConfirmPost(false);
    navigate(`/journal/${saved.id}`, { replace: !entry });
  };

  const markRowTouched = (key: string) =>
    setTouchedRows((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));

  return (
    <div className="max-w-6xl pb-24">
      <PageHeader
        title={entry ? 'Ноорог бичилт засах' : 'Шинэ журналын бичилт'}
        subtitle="Дебит, кредитийн нийлбэр тэнцсэн үед хадгалах боломжтой"
        back={
          <Link
            to={entry ? `/journal/${entry.id}` : '/journal'}
            className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="size-3.5" /> {entry ? 'Бичилт рүү буцах' : 'Журналын жагсаалт'}
          </Link>
        }
      />

      <Card className="p-4">
        <div className="grid gap-4 md:grid-cols-[10rem_12rem_1fr]">
          <Field label="Огноо" htmlFor="date" required error={headerTouched.date ? (dateError ?? undefined) : undefined}>
            <Input
              id="date"
              type="date"
              value={date}
              invalid={headerTouched.date && !!dateError}
              onChange={(e) => setDate(e.target.value)}
              onBlur={() => setHeaderTouched((t) => ({ ...t, date: true }))}
            />
          </Field>
          <Field label="Баримтын дугаар" htmlFor="reference" error={referenceError ?? undefined}>
            <Input
              id="reference"
              value={reference}
              maxLength={100}
              placeholder="Жишээ: КО-0001"
              invalid={!!referenceError}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          <Field
            label="Гүйлгээний утга"
            htmlFor="description"
            required
            error={headerTouched.description ? (descriptionError ?? undefined) : undefined}
          >
            <Input
              id="description"
              value={description}
              maxLength={500}
              autoFocus={!entry}
              placeholder="Жишээ: Бараа бэлнээр борлуулсан"
              invalid={headerTouched.description && !!descriptionError}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => setHeaderTouched((t) => ({ ...t, description: true }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  focusCell(0, 0);
                }
              }}
            />
          </Field>
        </div>
        {period?.status === 'closed' && (
          <InfoAlert tone="amber" className="mt-3">
            Энэ огноо хаагдсан тайлант үед ({period.year} оны {monthName(period.month).toLowerCase()}) хамаарна. Ноорог хадгалж болно, гэхдээ
            батлах боломжгүй.
          </InfoAlert>
        )}
        {periodMissing && (
          <InfoAlert tone="amber" className="mt-3">
            Энэ огноонд тайлант үе бүртгэгдээгүй байна. Батлах үед алдаа гарч болзошгүй.
          </InfoAlert>
        )}
      </Card>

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
                      placeholder={description || 'Тайлбар'}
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

      {/* Доод товчны мөр */}
      <div className="fixed right-0 bottom-0 left-56 z-30 border-t border-slate-200 bg-white/95 px-6 py-3 backdrop-blur print:hidden">
        <div className="flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 text-sm">
            {submitError ? (
              <ErrorAlert error={submitError} className="py-1.5" />
            ) : canSubmit ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <CircleCheck className="size-4" /> Бичилт тэнцсэн, хадгалахад бэлэн
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <CircleExclamationPoint className="size-4 text-amber-500" />
                {validation.formError ?? descriptionError ?? dateError ?? referenceError}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Button onClick={() => navigate(entry ? `/journal/${entry.id}` : '/journal')} disabled={pending}>
              Болих
            </Button>
            <Button
              icon={<Save className="size-4" />}
              disabled={!canSubmit || pending}
              loading={saveMutation.isPending && !confirmPost}
              onClick={() => void submit(false)}
            >
              Ноорог хадгалах
            </Button>
            <Button
              variant="success"
              icon={<Send className="size-4" />}
              disabled={!canSubmit || pending || period?.status === 'closed'}
              title={period?.status === 'closed' ? 'Хаагдсан тайлант үед батлах боломжгүй' : undefined}
              onClick={() => setConfirmPost(true)}
            >
              Батлах
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmPost}
        title="Бичилтийг батлах"
        confirmLabel="Хадгалаад батлах"
        tone="success"
        loading={pending}
        onConfirm={() => void submit(true)}
        onClose={() => setConfirmPost(false)}
      >
        <p>
          Бичилтийг хадгалаад батлах уу? Батлагдсан бичилтэд дугаар олгогдох бөгөөд дараа нь засах, устгах боломжгүй — зөвхөн буцаалт (сторно)
          хийнэ.
        </p>
        <p className="tabular-nums">
          Дүн: <b>{formatMoney(totals.totalDebit)}</b>
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Хадгалаагүй өөрчлөлт байна"
        confirmLabel="Хадгалахгүй гарах"
        cancelLabel="Үлдэх"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      >
        <p>Энэ бичилтэд хадгалаагүй өөрчлөлт байна. Хуудаснаас гарвал өөрчлөлт алга болно.</p>
      </ConfirmDialog>
    </div>
  );
}
