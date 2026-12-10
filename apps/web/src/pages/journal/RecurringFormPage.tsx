import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Save } from 'lucide-react';
import Decimal from 'decimal.js';
import {
  RecurringEntryInput,
  RecurringFrequency,
  RecurringFrequencyLabel,
  type Account,
  type RecurringEntryDetail,
} from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useRecurringEntry, useSaveRecurringEntry } from '@/api/hooks';
import { JournalLinesEditor } from '@/components/JournalLinesEditor';
import { Button, Card, Checkbox, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { formatDate, isValidIsoDate, today } from '@/lib/dates';
import { emptyLine, toJournalLineInputs, validateLines, type DraftLine } from '@/lib/journal-lines';
import { canWriteLedger } from '@/lib/permissions';
import { previewOccurrences } from '@/lib/recurring';

/** Хуудас: /journal/recurring/new эсвэл /journal/recurring/:id/edit */
export function RecurringFormPage() {
  const { id } = useParams();
  const { company } = useCurrentCompany();
  const entryQ = useRecurringEntry(id);
  const accountsQ = useAccounts();

  if (company && !canWriteLedger(company.role)) {
    return (
      <div className="max-w-2xl">
        <InfoAlert tone="amber">Давтагдах бичилт үүсгэх, засах эрх танд байхгүй (зөвхөн харах эрхтэй).</InfoAlert>
      </div>
    );
  }
  if (accountsQ.isLoading || (id && entryQ.isLoading)) return <PageLoader />;
  if (accountsQ.error) return <ErrorAlert error={accountsQ.error} onRetry={() => void accountsQ.refetch()} />;
  if (id && entryQ.error) return <ErrorAlert error={entryQ.error} onRetry={() => void entryQ.refetch()} />;
  const entry = id ? (entryQ.data ?? null) : null;
  return <RecurringForm key={entry?.id ?? 'new'} entry={entry} accounts={accountsQ.data ?? []} />;
}

function linesFromEntry(entry: RecurringEntryDetail | null): DraftLine[] {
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
      }),
    );
  return lines.length >= 2 ? lines : [...lines, emptyLine()];
}

function RecurringForm({ entry, accounts }: { entry: RecurringEntryDetail | null; accounts: Account[] }) {
  const navigate = useNavigate();
  const toast = useToast();
  const save = useSaveRecurringEntry();

  const [name, setName] = useState(entry?.name ?? '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [reference, setReference] = useState(entry?.reference ?? '');
  const [frequency, setFrequency] = useState<RecurringFrequency>(entry?.frequency ?? 'monthly');
  const [dayOfMonth, setDayOfMonth] = useState(String(entry?.dayOfMonth ?? 1));
  const [startDate, setStartDate] = useState(entry?.startDate ?? today());
  const [endDate, setEndDate] = useState(entry?.endDate ?? '');
  const [autoPost, setAutoPost] = useState(entry?.autoPost ?? false);
  const [isActive, setIsActive] = useState(entry?.isActive ?? true);
  const [lines, setLines] = useState<DraftLine[]>(() => linesFromEntry(entry));
  const [touched, setTouched] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const gridRef = useRef<HTMLTableSectionElement>(null);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  // Давтагдах бичилтэд валют байхгүй
  const validation = useMemo(() => validateLines(lines, (id) => isPostableAccount(byId.get(id))), [lines, byId]);

  const day = Number(dayOfMonth);
  const dayError = !Number.isInteger(day) || day < 1 || day > 31 ? '1-31 хооронд бүхэл тоо оруулна уу' : null;
  const nameError = !name.trim() ? 'Нэр оруулна уу' : null;
  const descriptionError = !description.trim() ? 'Гүйлгээний утга оруулна уу' : null;
  const startError = !isValidIsoDate(startDate) ? 'Эхлэх огноо буруу байна' : null;
  const endError = endDate && !isValidIsoDate(endDate) ? 'Дуусах огноо буруу байна' : endDate && startDate && endDate < startDate ? 'Дуусах огноо эхлэх огнооноос өмнө байж болохгүй' : null;
  const headerValid = !nameError && !descriptionError && !dayError && !startError && !endError;
  const canSubmit = headerValid && validation.canSubmit;

  const preview = useMemo(
    () =>
      !dayError && !startError && !endError
        ? previewOccurrences({ frequency, dayOfMonth: day, startDate, endDate: endDate || null }, 3)
        : [],
    [frequency, day, startDate, endDate, dayError, startError, endError],
  );

  const submit = async () => {
    setSubmitError(null);
    setTouched(true);
    if (!canSubmit) return;
    const parsed = RecurringEntryInput.safeParse({
      name: name.trim(),
      description: description.trim(),
      reference: reference.trim() || null,
      frequency,
      dayOfMonth: day,
      startDate,
      endDate: endDate || null,
      autoPost,
      isActive,
      lines: toJournalLineInputs(lines).map((l) => ({
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        description: l.description ?? null,
        partnerId: l.partnerId ?? null,
      })),
    });
    if (!parsed.success) {
      setSubmitError([...new Set(parsed.error.issues.map((i) => i.message))].join('\n'));
      return;
    }
    try {
      const saved = await save.mutateAsync({ id: entry?.id, input: parsed.data });
      toast.success(entry ? 'Давтагдах бичилт шинэчлэгдлээ' : 'Давтагдах бичилт хадгалагдлаа');
      navigate(`/journal/recurring/${saved.id}`, { replace: !entry });
    } catch (e) {
      setSubmitError(e);
    }
  };

  const back = entry ? `/journal/recurring/${entry.id}` : '/journal/recurring';

  return (
    <div className="max-w-6xl pb-8">
      <PageHeader
        title={entry ? 'Давтагдах бичилт засах' : 'Шинэ давтагдах бичилт'}
        subtitle="Өмнө үүссэн журналын бичилтэд өөрчлөлт нөлөөлөхгүй"
        back={
          <Link to={back} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> {entry ? 'Загвар руу буцах' : 'Давтагдах бичилтийн жагсаалт'}
          </Link>
        }
      />

      <Card className="p-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Нэр" htmlFor="rec-name" required error={touched ? (nameError ?? undefined) : undefined}>
            <Input id="rec-name" value={name} maxLength={200} autoFocus={!entry} placeholder="Жишээ: Оффисын түрээс" invalid={touched && !!nameError} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Баримтын дугаар" htmlFor="rec-reference">
            <Input id="rec-reference" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <div className="md:col-span-2">
            <Field
              label="Гүйлгээний утга"
              htmlFor="rec-description"
              required
              hint="{year} — он, {month} — сар (2 оронтой), {period} — YYYY-MM. Үүсэх огноогоор солигдоно. Мөрийн тайлбарт мөн ажиллана."
              error={touched ? (descriptionError ?? undefined) : undefined}
            >
              <Input
                id="rec-description"
                value={description}
                maxLength={500}
                placeholder="Жишээ: {year} оны {month}-р сарын түрээс"
                invalid={touched && !!descriptionError}
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    gridRef.current?.querySelector<HTMLElement>('[data-cell="0:0"]')?.focus();
                  }
                }}
              />
            </Field>
          </div>
          <Field label="Давтамж" htmlFor="rec-frequency" required>
            <Select id="rec-frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}>
              {RecurringFrequency.options.map((f) => (
                <option key={f} value={f}>
                  {RecurringFrequencyLabel[f]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Сарын өдөр" htmlFor="rec-day" required hint="31 = сарын сүүлийн өдөр" error={dayError ?? undefined}>
            <Input id="rec-day" type="number" min={1} max={31} value={dayOfMonth} invalid={!!dayError} onChange={(e) => setDayOfMonth(e.target.value)} className="w-28" />
          </Field>
          <Field label="Эхлэх огноо" htmlFor="rec-start" required error={startError ?? undefined}>
            <Input id="rec-start" type="date" value={startDate} invalid={!!startError} onChange={(e) => setStartDate(e.target.value)} className="w-44" />
          </Field>
          <Field label="Дуусах огноо" htmlFor="rec-end" hint="Хоосон бол хязгааргүй" error={endError ?? undefined}>
            <Input id="rec-end" type="date" value={endDate} invalid={!!endError} onChange={(e) => setEndDate(e.target.value)} className="w-44" />
          </Field>
          <div className="flex flex-wrap gap-x-6 gap-y-2 md:col-span-2">
            <Checkbox label="Шууд батлах (унтраалттай бол ноорог үүснэ)" checked={autoPost} onChange={(e) => setAutoPost(e.target.checked)} />
            <Checkbox label="Идэвхтэй" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </div>
        </div>
        <div className="mt-4 border-t border-slate-100 pt-3 text-sm">
          <span className="font-medium text-slate-700">Дараагийн 3 давталт: </span>
          {preview.length > 0 ? (
            <span className="tabular-nums text-slate-700">{preview.map(formatDate).join(' · ')}</span>
          ) : (
            <span className="text-slate-400">{headerValid || (!dayError && !startError && !endError) ? 'Давталт олдсонгүй' : 'Огноо, өдрөө зөв оруулна уу'}</span>
          )}
        </div>
      </Card>

      <JournalLinesEditor
        accounts={accounts}
        lines={lines}
        setLines={setLines}
        validation={validation}
        descriptionPlaceholder={description}
        gridRef={gridRef}
        showCurrency={false}
      />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-sm text-slate-500">
          {submitError ? <ErrorAlert error={submitError} className="py-1.5" /> : touched && !canSubmit ? (validation.formError ?? nameError ?? descriptionError ?? dayError ?? startError ?? endError) : null}
        </div>
        <div className="flex gap-2">
          <Button onClick={() => navigate(back)} disabled={save.isPending}>
            Болих
          </Button>
          <Button variant="primary" write icon={<Save className="size-4" />} loading={save.isPending} disabled={touched && !canSubmit} onClick={() => void submit()}>
            Хадгалах
          </Button>
        </div>
      </div>
    </div>
  );
}
