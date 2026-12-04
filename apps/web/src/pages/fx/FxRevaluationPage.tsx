import { useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw, Undo2 } from 'lucide-react';
import { formatMoney } from '@sanhuu/shared';
import { useCancelFxRevaluation, useCurrentCompany, useFxRevaluation, usePeriods, usePostFxRevaluation } from '@/api/hooks';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, InfoAlert, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { currentYear, formatDate, monthName, today } from '@/lib/dates';
import { canWriteLedger } from '@/lib/permissions';

const signed = (v: string) => (
  <span className={cn('tabular-nums', v.startsWith('-') ? 'text-red-600' : 'text-emerald-700')}>{formatMoney(v)}</span>
);

export function FxRevaluationPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteLedger(company?.role);
  const toast = useToast();
  const [year, setYear] = useState(currentYear());
  const periodsQ = usePeriods(year);
  const periods = periodsQ.data ?? [];
  const t = today();
  // Анхдагч: өнгөрсөн хамгийн сүүлийн нээлттэй сар (эсвэл одоогийн)
  const fallback = [...periods].reverse().find((p) => p.status === 'open' && p.endDate <= t) ?? periods.find((p) => p.startDate <= t && t <= p.endDate) ?? periods[0];
  const [periodId, setPeriodId] = useState<string>('');
  const period = periods.find((p) => p.id === periodId) ?? fallback;

  const q = useFxRevaluation(period?.id);
  const post = usePostFxRevaluation();
  const cancel = useCancelFxRevaluation();
  const [confirm, setConfirm] = useState<'post' | 'cancel' | null>(null);
  const preview = q.data;
  const years = [...new Set([year, ...Array.from({ length: 5 }, (_, i) => currentYear() - i)])].sort((a, b) => b - a);
  const closed = period?.status === 'closed';

  const run = async () => {
    if (!preview || !period) return;
    try {
      if (confirm === 'post') {
        const e = await post.mutateAsync({ periodId: period.id });
        toast.success(`Ханшийн тэгшитгэл батлагдлаа (${e.number})`);
      } else if (confirm === 'cancel' && preview.postedEntryId) {
        await cancel.mutateAsync(preview.postedEntryId);
        toast.success('Ханшийн тэгшитгэл цуцлагдлаа');
      }
      setConfirm(null);
    } catch {
      /* dialog */
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Ханшийн тэгшитгэл"
        subtitle="Үеийн эцэст валютын данс, авлага, өглөгийн үлдэгдлийг тухайн өдрийн ханшаар дахин үнэлнэ"
        actions={
          <div className="flex items-center gap-2">
            <Select aria-label="Он" value={year} onChange={(e) => (setYear(Number(e.target.value)), setPeriodId(''))} className="w-24">
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
            <Select aria-label="Сар" value={period?.id ?? ''} onChange={(e) => setPeriodId(e.target.value)} className="w-56" disabled={!periods.length}>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {monthName(p.month)}
                  {p.status === 'closed' ? ' (хаагдсан)' : ''}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      {periodsQ.isLoading || (period && q.isLoading) ? (
        <Card>
          <PageLoader />
        </Card>
      ) : periodsQ.error || q.error ? (
        <ErrorAlert error={periodsQ.error ?? q.error} onRetry={() => void (periodsQ.error ? periodsQ.refetch() : q.refetch())} />
      ) : !period || !preview ? (
        <Card>
          <EmptyState title={`${year} онд тайлант үе алга`}>«Тайлант үе» хэсгээс тайлант жил нээнэ үү.</EmptyState>
        </Card>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <span>
              Тэгшитгэх огноо: <b className="text-slate-900">{formatDate(preview.date)}</b>
            </span>
            {closed && <Badge tone="gray">Үе хаагдсан</Badge>}
            {preview.postedEntryId && (
              <Badge tone="green">
                Батлагдсан:{' '}
                <Link to={`/journal/${preview.postedEntryId}`} className="underline">
                  {preview.postedEntryNumber}
                </Link>
              </Badge>
            )}
          </div>

          {preview.missingRates.length > 0 && (
            <InfoAlert tone="amber" className="mb-3">
              {formatDate(preview.date)}-ний байдлаар ханш бүртгэгдээгүй валют: <b>{preview.missingRates.join(', ')}</b>.{' '}
              <Link to="/exchange-rates" className="underline">
                Ханш оруулах
              </Link>
            </InfoAlert>
          )}
          {(!preview.gainAccountId || !preview.lossAccountId) && preview.lines.length > 0 && (
            <InfoAlert tone="amber" className="mb-3">
              Ханшийн зөрүүний олз (6301) / гарз (8301) данс олдсонгүй — дансны төлөвлөгөөгөө шалгана уу.
            </InfoAlert>
          )}

          <Card>
            {preview.lines.length === 0 ? (
              <EmptyState title={preview.postedEntryId ? 'Энэ үеийн тэгшитгэл хийгдсэн' : 'Тэгшитгэх зөрүү алга'}>
                {preview.postedEntryId
                  ? 'Цуцалбал зөрүүг дахин тооцно.'
                  : 'Валютын дансны үлдэгдэл тухайн өдрийн ханшаар аль хэдийн үнэлэгдсэн, эсвэл валютын данс байхгүй.'}
              </EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                      <th className="px-3 py-2">Данс</th>
                      <th className="px-3 py-2">Харилцагч</th>
                      <th className="px-3 py-2 text-right">Валютын үлдэгдэл</th>
                      <th className="px-3 py-2 text-right">Ханш</th>
                      <th className="px-3 py-2 text-right">Одоогийн ₮</th>
                      <th className="px-3 py-2 text-right">Дахин үнэлсэн ₮</th>
                      <th className="px-3 py-2 text-right">Зөрүү</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.lines.map((l) => (
                      <tr key={`${l.accountId}:${l.partnerId ?? ''}`} className="hover:bg-slate-50">
                        <td className="px-3 py-2">
                          <span className="font-mono text-xs text-slate-500">{l.accountCode}</span> {l.accountName}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{l.partnerName ?? '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatMoney(l.balanceCurrency)} <span className="text-xs text-slate-500">{l.currency}</span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{Number(l.rate).toLocaleString('mn-MN', { maximumFractionDigits: 6 })}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMoney(l.balanceMnt)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMoney(l.revaluedMnt)}</td>
                        <td className="px-3 py-2 text-right font-medium">{signed(l.difference)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 text-sm">
                      <td colSpan={6} className="px-3 py-2 text-right text-slate-600">
                        Олз (6301) / Гарз (8301)
                      </td>
                      <td className="px-3 py-2 text-right font-medium whitespace-nowrap">
                        {signed(preview.totalGain)} / {signed(`-${preview.totalLoss}`)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>

          {canEdit && (
            <div className="mt-3 flex gap-2">
              {preview.postedEntryId ? (
                <Button icon={<Undo2 className="size-4" />} disabled={closed} onClick={() => (cancel.reset(), setConfirm('cancel'))}>
                  Тэгшитгэлийг цуцлах
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<RefreshCw className="size-4" />}
                  disabled={closed || preview.lines.length === 0 || preview.missingRates.length > 0}
                  onClick={() => (post.reset(), setConfirm('post'))}
                >
                  Тэгшитгэл батлах
                </Button>
              )}
            </div>
          )}

          <ConfirmDialog
            open={!!confirm}
            title={confirm === 'cancel' ? 'Ханшийн тэгшитгэл цуцлах' : 'Ханшийн тэгшитгэл батлах'}
            confirmLabel={confirm === 'cancel' ? 'Цуцлах' : 'Батлах'}
            tone={confirm === 'cancel' ? 'danger' : 'primary'}
            loading={post.isPending || cancel.isPending}
            error={post.error ?? cancel.error}
            onClose={() => setConfirm(null)}
            onConfirm={() => void run()}
          >
            {confirm === 'cancel'
              ? `${preview.postedEntryNumber} бичилтийг ${formatDate(preview.date)}-ний огноогоор сторнодоно.`
              : `${formatDate(preview.date)}-ний огноогоор олз ${formatMoney(preview.totalGain)}₮, гарз ${formatMoney(preview.totalLoss)}₮-ийн журналын бичилт батлагдана.`}
          </ConfirmDialog>
        </>
      )}
    </div>
  );
}
