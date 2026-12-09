import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, Calculator, Send, TrendingDown } from 'lucide-react';
import type { DepreciationRunLine, DepreciationRunPreview } from '@sanhuu/shared';
import {
  useCancelDepreciationRun,
  useCreateDepreciationRun,
  useCurrentCompany,
  useDepreciationRun,
  useDepreciationRuns,
  usePreviewDepreciationRun,
} from '@/api/hooks';
import { EntryLink, FaHead, InfoItem, RunStatusBadge } from '@/components/fixed-assets';
import { Amount } from '@/components/ledger';
import { Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDateTime, MONTH_NAMES } from '@/lib/dates';
import { nextRunPeriod, periodLabel } from '@/lib/fixed-assets';
import { canWriteInvoicing } from '@/lib/permissions';

function LinesTable({ lines, totalAmount, totalTaxAmount }: { lines: DepreciationRunLine[]; totalAmount: string; totalTaxAmount: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <FaHead>
          <th className="w-28 px-3 py-2">Дугаар</th>
          <th className="px-3 py-2">Нэр</th>
          <th className="px-3 py-2">Ангилал</th>
          <th className="px-3 py-2 text-right">Элэгдэл</th>
          <th className="px-3 py-2 text-right">Татварын элэгдэл</th>
          <th className="px-3 py-2 text-right">Хуримтлагдсан</th>
          <th className="px-3 py-2 text-right">Цэвэр дүн</th>
        </FaHead>
        <tbody className="divide-y divide-slate-100">
          {lines.map((l) => (
            <tr key={l.assetId}>
              <td className="px-3 py-1.5 font-mono text-xs">{l.assetCode}</td>
              <td className="px-3 py-1.5">
                <Link to={`/fixed-assets/assets/${l.assetId}`} className="hover:text-blue-700 hover:underline">
                  {l.assetName}
                </Link>
              </td>
              <td className="px-3 py-1.5 text-slate-600">{l.categoryName}</td>
              <td className="px-3 py-1.5 text-right"><Amount value={l.amount} /></td>
              <td className="px-3 py-1.5 text-right"><Amount value={l.taxAmount} /></td>
              <td className="px-3 py-1.5 text-right"><Amount value={l.accumulatedAfter} /></td>
              <td className="px-3 py-1.5 text-right"><Amount value={l.netBookValueAfter} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
            <td className="px-3 py-2" colSpan={3}>Нийт</td>
            <td className="px-3 py-2 text-right"><Amount value={totalAmount} /></td>
            <td className="px-3 py-2 text-right"><Amount value={totalTaxAmount} /></td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function RunPanel({ defaultYear, defaultMonth }: { defaultYear: number; defaultMonth: number }) {
  const toast = useToast();
  const navigate = useNavigate();
  const preview = usePreviewDepreciationRun();
  const create = useCreateDepreciationRun();
  const [year, setYear] = useState(String(defaultYear));
  const [month, setMonth] = useState(defaultMonth);
  const [result, setResult] = useState<DepreciationRunPreview | null>(null);
  const [confirm, setConfirm] = useState(false);
  const yearNum = Number(year);
  const validYear = Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2100;

  const doPreview = async () => {
    if (!validYear) return;
    setResult(null);
    try {
      setResult(await preview.mutateAsync({ year: yearNum, month }));
    } catch {
      /* preview.error */
    }
  };
  const doPost = async () => {
    try {
      const run = await create.mutateAsync({ year: yearNum, month });
      toast.success(`${periodLabel(run.year, run.month)} сарын элэгдэл бодогдлоо`);
      setConfirm(false);
      setResult(null);
      navigate(`/fixed-assets/depreciation/${run.id}`);
    } catch {
      /* dialog дотор */
    }
  };
  const change = (patch: () => void) => {
    patch();
    setResult(null);
    preview.reset();
  };

  return (
    <Card className="mb-4">
      <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-800">Сарын элэгдэл бодох</h2>
      <div className="flex flex-wrap items-end gap-3 p-4">
        <Field label="Жил" htmlFor="dep-year">
          <Input id="dep-year" inputMode="numeric" className="w-24" value={year} invalid={!validYear} onChange={(e) => change(() => setYear(e.target.value.replace(/\D/g, '').slice(0, 4)))} />
        </Field>
        <Field label="Сар" htmlFor="dep-month">
          <Select id="dep-month" className="w-40" value={month} onChange={(e) => change(() => setMonth(Number(e.target.value)))}>
            {MONTH_NAMES.map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Button icon={<Calculator className="size-4" />} loading={preview.isPending} disabled={!validYear} onClick={() => void doPreview()}>
          Урьдчилан харах
        </Button>
      </div>
      <div className="px-4 pb-4">
        <ErrorAlert error={preview.error} />
        {result && (
          <div className="space-y-3">
            {result.blockedReason && <InfoAlert tone="amber">{result.blockedReason}</InfoAlert>}
            {result.lines.length === 0 ? (
              <p className="py-4 text-center text-sm text-slate-500">Энэ сард элэгдүүлэх хөрөнгө байхгүй.</p>
            ) : (
              <div className="rounded-md border border-slate-200">
                <LinesTable lines={result.lines} totalAmount={result.totalAmount} totalTaxAmount={result.totalTaxAmount} />
              </div>
            )}
            <div className="flex justify-end">
              <Button write variant="success" icon={<Send className="size-4" />} disabled={!!result.blockedReason} onClick={() => { create.reset(); setConfirm(true); }}>
                Батлах
              </Button>
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Элэгдэл батлах"
        confirmLabel="Батлах"
        tone="success"
        loading={create.isPending}
        error={create.error}
        onConfirm={() => void doPost()}
        onClose={() => setConfirm(false)}
      >
        <p>
          {periodLabel(yearNum, month)} сарын элэгдэл (<Amount value={result?.totalAmount} />) бодогдож, журналын бичилт үүснэ. Үргэлжлүүлэх үү?
        </p>
      </ConfirmDialog>
    </Card>
  );
}

export function DepreciationRunsPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: runs, isLoading, error, refetch } = useDepreciationRuns();
  if (isLoading) return <PageLoader />;
  if (error || !runs) return <ErrorAlert error={error} onRetry={() => void refetch()} />;
  const now = new Date();
  const next = nextRunPeriod(runs, { year: now.getFullYear(), month: now.getMonth() + 1 });

  return (
    <div className="max-w-6xl">
      <PageHeader title="Элэгдэл" subtitle="Сар бүр компани даяар нэг тооцоо хийнэ" />
      {canEdit && <RunPanel key={`${next.year}-${next.month}`} defaultYear={next.year} defaultMonth={next.month} />}
      <Card>
        {runs.length === 0 ? (
          <EmptyState title="Элэгдлийн тооцоо хийгдээгүй байна" icon={<TrendingDown className="size-8" />} />
        ) : (
          <table className="w-full text-sm">
            <FaHead>
              <th className="px-3 py-2">Сар</th>
              <th className="w-32 px-3 py-2">Төлөв</th>
              <th className="px-3 py-2 text-right">Элэгдэл</th>
              <th className="px-3 py-2 text-right">Татварын элэгдэл</th>
              <th className="w-24 px-3 py-2 text-right">Хөрөнгө</th>
              <th className="w-32 px-3 py-2">Журнал</th>
            </FaHead>
            <tbody className="divide-y divide-slate-100">
              {runs.map((r) => (
                <tr key={r.id} className={r.status === 'cancelled' ? 'text-slate-400' : undefined}>
                  <td className="px-3 py-1.5">
                    <Link to={`/fixed-assets/depreciation/${r.id}`} className="font-medium text-blue-700 hover:underline">
                      {periodLabel(r.year, r.month)}
                    </Link>
                  </td>
                  <td className="px-3 py-1.5"><RunStatusBadge status={r.status} /></td>
                  <td className="px-3 py-1.5 text-right"><Amount value={r.totalAmount} /></td>
                  <td className="px-3 py-1.5 text-right"><Amount value={r.totalTaxAmount} /></td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.assetCount}</td>
                  <td className="px-3 py-1.5">{r.journalEntryId ? <EntryLink id={r.journalEntryId}>Журнал</EntryLink> : <span className="text-slate-400">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

export function DepreciationRunDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: run, isLoading, error, refetch } = useDepreciationRun(id);
  const { data: runs } = useDepreciationRuns();
  const cancel = useCancelDepreciationRun();
  const [confirm, setConfirm] = useState(false);

  if (isLoading) return <PageLoader />;
  if (error || !run) return <ErrorAlert error={error ?? 'Тооцоо олдсонгүй'} onRetry={() => void refetch()} />;

  const latestPosted = (runs ?? []).filter((r) => r.status === 'posted').sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))[0];
  const canCancel = canEdit && run.status === 'posted' && latestPosted?.id === run.id;
  const period = periodLabel(run.year, run.month);

  const doCancel = async () => {
    try {
      await cancel.mutateAsync(run.id);
      toast.success(`${period} сарын элэгдэл цуцлагдлаа`);
      setConfirm(false);
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            Элэгдэл {period} <RunStatusBadge status={run.status} />
          </span>
        }
        back={
          <Link to="/fixed-assets/depreciation" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> Элэгдлийн жагсаалт
          </Link>
        }
        actions={
          canCancel && (
            <Button write variant="danger" icon={<Ban className="size-4" />} onClick={() => { cancel.reset(); setConfirm(true); }}>
              Цуцлах
            </Button>
          )
        }
      />
      <Card className="mb-4 p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <InfoItem label="Бодогдсон"><span>{formatDateTime(run.postedAt)}</span></InfoItem>
          <InfoItem label="Журнал">{run.journalEntryId ? <EntryLink id={run.journalEntryId}>Журнал харах</EntryLink> : null}</InfoItem>
          <InfoItem label="Цуцалсан">{run.cancelledAt && formatDateTime(run.cancelledAt)}</InfoItem>
          <InfoItem label="Сторно журнал">{run.reversalEntryId ? <EntryLink id={run.reversalEntryId}>Журнал харах</EntryLink> : null}</InfoItem>
        </dl>
        {run.status === 'posted' && !canCancel && canEdit && <p className="mt-3 text-xs text-slate-500">Зөвхөн хамгийн сүүлийн бодогдсон тооцоог цуцлах боломжтой.</p>}
      </Card>
      <Card>
        {run.lines.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Мөр байхгүй.</p> : <LinesTable lines={run.lines} totalAmount={run.totalAmount} totalTaxAmount={run.totalTaxAmount} />}
      </Card>
      <ConfirmDialog
        open={confirm}
        title="Элэгдэл цуцлах"
        confirmLabel="Цуцлах"
        tone="danger"
        loading={cancel.isPending}
        error={cancel.error}
        onConfirm={() => void doCancel()}
        onClose={() => setConfirm(false)}
      >
        <p>{period} сарын элэгдлийн журнал сторно болно. Энэ сараас хойш данснаас хассан хөрөнгө байвал цуцлах боломжгүй.</p>
      </ConfirmDialog>
    </div>
  );
}
