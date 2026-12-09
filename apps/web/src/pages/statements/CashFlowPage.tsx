import { ExportButtons } from '@/components/ExportButtons';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChartColumn } from 'lucide-react';
import { CASH_FLOW_TITLE, StatementColumnLabel } from '@sanhuu/shared';
import { useCashFlow, useCurrentCompany } from '@/api/hooks';
import { DateRangeFields } from '@/components/ledger';
import { BalancedIndicator, ColumnLabel, PrintTitle, StatementTable } from '@/components/statements';
import { Card, Checkbox, EmptyState, ErrorAlert, PageHeader, PageLoader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, startOfYear, today } from '@/lib/dates';

/** Iteration 12: Мөнгөн гүйлгээний тайлан (шууд арга) */
export function CashFlowPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const [hideZero, setHideZero] = useState(true);
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : startOfYear();
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : today();
  const rangeError = from > to ? 'Эхлэх огноо дуусах огнооноос хойш байна' : null;
  const range = useMemo(() => (rangeError ? null : { from, to }), [from, to, rangeError]);
  const { data, isLoading, error, refetch, isFetching } = useCashFlow(range);
  const labels = StatementColumnLabel.income;

  const setRange = (r: { from: string; to: string }) => {
    const next = new URLSearchParams(params);
    if (r.from) next.set('from', r.from);
    if (r.to) next.set('to', r.to);
    setParams(next, { replace: true });
  };

  return (
    <div className="max-w-5xl">
      <div className="print:hidden">
        <PageHeader
          title={CASH_FLOW_TITLE}
          subtitle="Шууд арга: мөнгөн дансны гүйлгээг харьцсан дансны тайлангийн мөрөөр ангилна. Харьцуулах багана — ижил урттай өмнөх хугацаа."
          actions={
            <ExportButtons disabled={!data} orientation="portrait" getTable={() => ({
                title: CASH_FLOW_TITLE,
                period: `${formatDate(from)} – ${formatDate(to)}`,
                fileSuffix: [from, to],
                columns: [
                  { header: 'Мөр', key: 'ref', width: 10 },
                  { header: 'Үзүүлэлт', key: 'name', width: 60 },
                  { header: labels.current + ' ' + formatDate(data!.from) + '–' + formatDate(data!.to), key: 'current', type: 'money' as const },
                  { header: labels.comparative + ' ' + formatDate(data!.comparativeFrom) + '–' + formatDate(data!.comparativeTo), key: 'comparative', type: 'money' as const },
                ],
                rows: data!.rows
                  .filter((r) => !hideZero || r.kind !== 'line' || Number(r.current ?? 0) !== 0 || Number(r.comparative ?? 0) !== 0)
                  .map((r) => ({ values: { ref: r.ref, name: r.name, current: r.current, comparative: r.comparative }, level: r.level })),
              })} />
          }
        />
      </div>

      <PrintTitle company={company?.name} title={CASH_FLOW_TITLE} subtitle={`${formatDate(from)} – ${formatDate(to)}`} />

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-3 print:hidden">
          <DateRangeFields value={{ from, to }} onChange={setRange} />
          <Checkbox label="Дүнгүй мөрийг нуух" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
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
          <>
            <div className="px-3 pt-3 print:hidden">
              <BalancedIndicator balanced={data.balanced} difference={data.difference} />
            </div>
            <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
              <StatementTable
                rows={data.rows}
                hideZero={hideZero}
                currentLabel={<ColumnLabel label={labels.current} sub={`${formatDate(data.from)} – ${formatDate(data.to)}`} />}
                comparativeLabel={
                  <ColumnLabel label={labels.comparative} sub={`${formatDate(data.comparativeFrom)} – ${formatDate(data.comparativeTo)}`} />
                }
              />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
