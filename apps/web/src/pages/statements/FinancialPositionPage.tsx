import { ExportButtons } from '@/components/ExportButtons';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Landmark } from 'lucide-react';
import Decimal from 'decimal.js';
import { StatementColumnLabel, StatementKindLabel, formatMoney } from '@sanhuu/shared';
import { useCurrentCompany, useFinancialPosition } from '@/api/hooks';
import { BalancedIndicator, ColumnLabel, PrintTitle, StatementTable, UnmappedWarning } from '@/components/statements';
import { Card, Checkbox, EmptyState, ErrorAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { endOfMonthIso, formatDate, isValidIsoDate, today } from '@/lib/dates';
import { canManageStatements } from '@/lib/permissions';

const prevYearEnd = (iso: string) => `${Number(iso.slice(0, 4)) - 1}-12-31`;

export function FinancialPositionPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const [hideZero, setHideZero] = useState(true);
  const raw = params.get('date');
  const date = isValidIsoDate(raw) ? raw : today();
  const { data, isLoading, error, refetch, isFetching } = useFinancialPosition(date);
  const labels = StatementColumnLabel.financial_position;

  const setDate = (d: string) => {
    if (!isValidIsoDate(d)) return;
    const next = new URLSearchParams(params);
    next.set('date', d);
    setParams(next, { replace: true });
  };

  const t = today();
  const presets = [
    { label: 'Өнөөдөр', date: t },
    { label: 'Энэ сарын эцэс', date: endOfMonthIso(t) },
    { label: 'Өмнөх оны эцэс', date: prevYearEnd(t) },
  ];

  return (
    <div className="max-w-5xl">
      <div className="print:hidden">
        <PageHeader
          title={StatementKindLabel.financial_position}
          subtitle="Батлагдсан бичилтээр. Харьцуулах багана — өмнөх тайлант жилийн эцсийн үлдэгдэл."
          actions={
            <ExportButtons disabled={!data} orientation="portrait" getTable={() => ({
                title: StatementKindLabel.financial_position,
                period: `${formatDate(date)}-ны байдлаар`,
                fileSuffix: [date],
                columns: [
                  { header: 'Мөр', key: 'ref', width: 10 },
                  { header: 'Үзүүлэлт', key: 'name', width: 60 },
                  { header: labels.current + ' ' + formatDate(data!.date), key: 'current', type: 'money' as const },
                  { header: labels.comparative + ' ' + formatDate(data!.comparativeDate), key: 'comparative', type: 'money' as const },
                ],
                rows: data!.rows
                  .filter((r) => !hideZero || r.kind !== 'line' || Number(r.current ?? 0) !== 0 || Number(r.comparative ?? 0) !== 0)
                  .map((r) => ({ values: { ref: r.ref, name: r.name, current: r.current, comparative: r.comparative }, level: r.level })),
              })} />
          }
        />
      </div>

      <PrintTitle company={company?.name} title={StatementKindLabel.financial_position} subtitle={`${formatDate(date)}-ны байдлаар`} />

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-3 print:hidden">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">Тайлангийн огноо</span>
              <Input type="date" className="w-40" value={date} required onChange={(e) => setDate(e.target.value)} />
            </label>
            <div className="flex gap-1 pb-0.5">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setDate(p.date)}
                  className={cn(
                    'h-8 rounded-md border px-2 text-xs font-medium',
                    p.date === date ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {data && <BalancedIndicator balanced={data.balanced} difference={data.difference} />}
            <Checkbox label="Дүнгүй мөрийг нуух" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
          </div>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data ? (
          <EmptyState title="Тайлан олдсонгүй" icon={<Landmark className="size-8" />} />
        ) : (
          <>
            <UnmappedWarning items={data.unmapped} canFix={canManageStatements(company?.role)} />
            <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
              <StatementTable
                rows={data.rows}
                hideZero={hideZero}
                currentLabel={<ColumnLabel label={labels.current} sub={formatDate(data.date)} />}
                comparativeLabel={<ColumnLabel label={labels.comparative} sub={formatDate(data.comparativeDate)} />}
              />
            </div>
            <div className="space-y-1 border-t border-slate-200 px-3 py-2 text-xs text-slate-500">
              {!new Decimal(data.unclosedProfit.current).isZero() || !new Decimal(data.unclosedProfit.comparative).isZero() ? (
                <p>
                  Хуримтлагдсан ашгийн мөрөнд хаагдаагүй орлого, зардлын цэвэр дүн (тайлант үеийн ашиг):{' '}
                  <span className="tabular-nums">{formatMoney(data.unclosedProfit.current)}</span> /{' '}
                  <span className="tabular-nums">{formatMoney(data.unclosedProfit.comparative)}</span> багтсан.
                </p>
              ) : null}
              {!data.balanced && (
                <p className="font-medium text-red-700">
                  Хөрөнгө ба (өр төлбөр + эздийн өмч) тэнцэхгүй байна. Зөрүү: {formatMoney(data.difference.current)} (тайлант) /{' '}
                  {formatMoney(data.difference.comparative)} (харьцуулах).
                  {data.unmapped.length > 0 && ' Мөрд холбогдоогүй дансуудыг холбоно уу.'}
                </p>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
