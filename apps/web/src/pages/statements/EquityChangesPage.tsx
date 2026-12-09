import { ExportButtons } from '@/components/ExportButtons';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { ChartColumn } from 'lucide-react';
import { EQUITY_CHANGES_TITLE, formatMoney } from '@sanhuu/shared';
import { useCurrentCompany, useEquityChanges } from '@/api/hooks';
import { DateRangeFields } from '@/components/ledger';
import { PrintTitle } from '@/components/statements';
import { Card, EmptyState, ErrorAlert, PageHeader, PageLoader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, startOfYear, today } from '@/lib/dates';

/** Iteration 12: Өмчийн өөрчлөлтийн тайлан */
export function EquityChangesPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : startOfYear();
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : today();
  const rangeError = from > to ? 'Эхлэх огноо дуусах огнооноос хойш байна' : null;
  const range = useMemo(() => (rangeError ? null : { from, to }), [from, to, rangeError]);
  const { data, isLoading, error, refetch, isFetching } = useEquityChanges(range);
  const setRange = (r: { from: string; to: string }) => {
    const next = new URLSearchParams(params);
    if (r.from) next.set('from', r.from);
    if (r.to) next.set('to', r.to);
    setParams(next, { replace: true });
  };

  return (
    <div className="max-w-6xl">
      <div className="print:hidden">
        <PageHeader
          title={EQUITY_CHANGES_TITLE}
          subtitle="Өмчийн бүрэлдэхүүн тус бүрийн эхний үлдэгдэл, тайлант үеийн цэвэр ашиг, бусад өөрчлөлт, эцсийн үлдэгдэл"
          actions={
            <ExportButtons disabled={!data} getTable={() => ({
                title: EQUITY_CHANGES_TITLE,
                period: `${formatDate(from)} – ${formatDate(to)}`,
                fileSuffix: [from, to],
                columns: [
                  { header: 'Үзүүлэлт', key: 'label', width: 40 },
                  ...data!.columns.map((c, i) => ({ header: c.name, key: `c${i}`, type: 'money' as const })),
                  { header: 'Нийт дүн', key: 'total', type: 'money' as const },
                ],
                rows: data!.rows.map((r) => ({
                  values: { label: r.label, total: r.total, ...Object.fromEntries(r.amounts.map((a, i) => [`c${i}`, a])) },
                })),
              })} />
          }
        />
      </div>
      <PrintTitle company={company?.name} title={EQUITY_CHANGES_TITLE} subtitle={`${formatDate(from)} – ${formatDate(to)}`} />
      <Card className="print:border-0 print:shadow-none">
        <div className="border-b border-slate-200 p-3 print:hidden">
          <DateRangeFields value={{ from, to }} onChange={setRange} />
        </div>
        {rangeError ? (
          <ErrorAlert className="m-3" error={rangeError} />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data ? (
          <EmptyState title="Тайлан олдсонгүй" icon={<ChartColumn className="size-8" />} />
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="px-3 py-2 text-left">Үзүүлэлт</th>
                  {data.columns.map((c) => (
                    <th key={c.code} className="max-w-32 px-3 py-2 text-right align-bottom font-medium">
                      {c.name}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-right align-bottom font-semibold text-slate-700">Нийт дүн</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => {
                  const strong = r.key === 'opening' || r.key === 'closing';
                  return (
                    <tr key={r.key} className={cn(strong && 'bg-slate-50 font-semibold')}>
                      <td className="px-3 py-2">{r.label}</td>
                      {r.amounts.map((a, i) => (
                        <td key={data.columns[i].code} className={cn('px-3 py-2 text-right tabular-nums', a.startsWith('-') && 'text-red-600')}>
                          {a === '0.00' ? '—' : formatMoney(a)}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatMoney(r.total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
