import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { ArrowLeft, CircleCheck, CircleExclamationPoint, Save, Send } from 'lucide-react';
import Decimal from 'decimal.js';
import { JournalEntryInput, formatMoney, type Account, type JournalEntry } from '@sanhuu/shared';
import { useAccounts, useJournalEntry, usePeriods, usePostJournalEntry, useSaveJournalEntry } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { JournalLinesEditor } from '@/components/JournalLinesEditor';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, InfoAlert, Input, LinkButton, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { currentYear, isValidIsoDate, monthName, today } from '@/lib/dates';
import {
  emptyLine,
  isBlankLine,
  toJournalLineInputs,
  validateLines,
  type DraftLine,
} from '@/lib/journal-lines';
import { parseMoneyInput } from '@/lib/money-input';

/** Хуудас: /journal/new эсвэл /journal/:id/edit */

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
  const [headerTouched, setHeaderTouched] = useState({ date: false, description: false });
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [initialSnapshot] = useState(() => snapshot(date, description, reference, lines));

  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const allowLeave = useRef(false);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const currencyOf = useCallback((id: string) => byId.get(id)?.currency ?? null, [byId]);
  const validation = useMemo(
    () => validateLines(lines, (id) => isPostableAccount(byId.get(id)), currencyOf),
    [lines, byId, currencyOf],
  );
  const { totals } = validation;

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


  const focusCell = (row: number, col: number) => {
    tbodyRef.current?.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`)?.focus();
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

      <JournalLinesEditor accounts={accounts} lines={lines} setLines={setLines} validation={validation} descriptionPlaceholder={description} gridRef={tbodyRef} />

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
