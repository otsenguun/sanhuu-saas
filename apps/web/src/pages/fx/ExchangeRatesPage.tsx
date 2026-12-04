import { useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';
import { CurrencyCode, CurrencyLabel, UpsertExchangeRatesInput, type ExchangeRate } from '@sanhuu/shared';
import { useCurrentCompany, useDeleteExchangeRate, useExchangeRates, useUpsertExchangeRates } from '@/api/hooks';
import { Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { formatDate, today } from '@/lib/dates';
import { canWriteLedger } from '@/lib/permissions';

const CURRENCIES = CurrencyCode.options;
type Row = { currency: CurrencyCode; rate: string };

/** Нэг өдрийн ханшуудыг нэг дор оруулах маягт (байгаа бол шинэчилнэ) */
function RatesForm() {
  const upsert = useUpsertExchangeRates();
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState<Row[]>([{ currency: 'USD', rate: '' }]);
  const [error, setError] = useState<string | null>(null);

  const used = new Set(rows.map((r) => r.currency));
  const nextCurrency = CURRENCIES.find((c) => !used.has(c));
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = async () => {
    const parsed = UpsertExchangeRatesInput.safeParse({ date, rates: rows.map((r) => ({ ...r, rate: r.rate.trim().replace(/\s/g, '') })) });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Мэдээллээ шалгана уу');
      return;
    }
    setError(null);
    try {
      const saved = await upsert.mutateAsync(parsed.data);
      toast.success(`${formatDate(date)}-ний ${saved.length} ханш хадгалагдлаа`);
      setRows([{ currency: 'USD', rate: '' }]);
    } catch {
      /* upsert.error */
    }
  };

  return (
    <Card className="mb-4 p-4">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Огноо" htmlFor="fx-date" required>
            <Input id="fx-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
          </Field>
          <p className="pb-2 text-xs text-slate-500">Монголбанкны албан ханш (1 валют = ₮). Тухайн өдөр байгаа ханш шинэчлэгдэнэ.</p>
        </div>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <Select
                aria-label="Валют"
                value={r.currency}
                onChange={(e) => setRow(i, { currency: e.target.value as CurrencyCode })}
                className="w-56"
              >
                {CURRENCIES.filter((c) => c === r.currency || !used.has(c)).map((c) => (
                  <option key={c} value={c}>
                    {c} — {CurrencyLabel[c]}
                  </option>
                ))}
              </Select>
              <Input
                aria-label={`${r.currency} ханш`}
                inputMode="decimal"
                placeholder="3450.00"
                value={r.rate}
                onChange={(e) => setRow(i, { rate: e.target.value })}
                className="w-40 text-right tabular-nums"
              />
              <span className="text-sm text-slate-500">₮</span>
              {rows.length > 1 && (
                <button
                  type="button"
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label={`${r.currency} мөрийг хасах`}
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            icon={<Plus className="size-3.5" />}
            disabled={!nextCurrency}
            onClick={() => nextCurrency && setRows((rs) => [...rs, { currency: nextCurrency, rate: '' }])}
          >
            Валют нэмэх
          </Button>
          <Button type="submit" variant="primary" size="sm" icon={<Save className="size-3.5" />} loading={upsert.isPending}>
            Хадгалах
          </Button>
        </div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <ErrorAlert error={upsert.error} />
      </form>
    </Card>
  );
}

export function ExchangeRatesPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteLedger(company?.role);
  const [currency, setCurrency] = useState<CurrencyCode | ''>('');
  const { data, isLoading, error, refetch, isFetching } = useExchangeRates(currency ? { currency } : {});
  const del = useDeleteExchangeRate();
  const toast = useToast();
  const [deleting, setDeleting] = useState<ExchangeRate | null>(null);

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Ханш"
        subtitle="Валютын гүйлгээ, ханшийн тэгшитгэлд ашиглах өдрийн ханш"
        actions={
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Валют
            <Select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode | '')} className="w-36">
              <option value="">Бүгд</option>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </label>
        }
      />

      {canEdit ? <RatesForm /> : <InfoAlert className="mb-3">Ханш оруулах эрх нягтлан, ерөнхий нягтлан, эзэмшигчид байна.</InfoAlert>}

      <Card className={cn(isFetching && !isLoading && 'opacity-70')}>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data?.length ? (
          <EmptyState title="Ханш бүртгэгдээгүй байна">Дээрх маягтаар Монголбанкны ханшийг оруулна уу.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="px-4 py-2">Огноо</th>
                <th className="px-4 py-2">Валют</th>
                <th className="px-4 py-2 text-right">Ханш (₮)</th>
                {canEdit && <th className="w-16 px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 text-slate-600 tabular-nums">{formatDate(r.date)}</td>
                  <td className="px-4 py-2">
                    <span className="font-medium text-slate-900">{r.currency}</span>
                    <span className="ml-2 text-xs text-slate-500">{CurrencyLabel[r.currency]}</span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{Number(r.rate).toLocaleString('mn-MN', { maximumFractionDigits: 6 })}</td>
                  {canEdit && (
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          del.reset();
                          setDeleting(r);
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label={`${formatDate(r.date)} ${r.currency} ханшийг устгах`}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <ConfirmDialog
        open={!!deleting}
        title="Ханш устгах"
        tone="danger"
        confirmLabel="Устгах"
        loading={del.isPending}
        error={del.error}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.id);
            toast.success('Ханш устгагдлаа');
            setDeleting(null);
          } catch {
            /* dialog */
          }
        }}
      >
        {deleting && `${formatDate(deleting.date)}-ний ${deleting.currency} ханшийг устгах уу? Батлагдсан гүйлгээнд нөлөөлөхгүй.`}
      </ConfirmDialog>
    </div>
  );
}
