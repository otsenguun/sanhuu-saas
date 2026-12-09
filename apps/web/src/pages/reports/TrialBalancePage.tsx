import { ExportButtons } from '@/components/ExportButtons';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Scale } from 'lucide-react';
import Decimal from 'decimal.js';
import type { TrialBalanceRow } from '@sanhuu/shared';
import { useCurrentCompany, useTrialBalance } from '@/api/hooks';
import { Amount, DateRangeFields } from '@/components/ledger';
import { Card, Checkbox, EmptyState, ErrorAlert, InfoAlert, PageHeader, PageLoader } from '@/components/ui';
import { formatDate, isValidIsoDate, startOfYear, today } from '@/lib/dates';
import { cn } from '@/lib/cn';

const COLS = ['openingDebit', 'openingCredit', 'periodDebit', 'periodCredit', 'closingDebit', 'closingCredit'] as const;

const isZeroRow = (r: Pick<TrialBalanceRow, (typeof COLS)[number]>) => COLS.every((c) => new Decimal(r[c]).isZero());

export function TrialBalancePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { company } = useCurrentCompany();
  const [hideZero, setHideZero] = useState(true);

  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : startOfYear();
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : today();
  const rangeError = from > to ? 'Эхлэх огноо дуусах огнооноос хойш байна' : null;
  const range = useMemo(() => (rangeError ? null : { from, to }), [from, to, rangeError]);
  const { data, isLoading, error, refetch, isFetching } = useTrialBalance(range);

  const rows = useMemo(() => (data ? (hideZero ? data.rows.filter((r) => !isZeroRow(r)) : data.rows) : []), [data, hideZero]);
  const t = data?.totals;
  const unbalanced =
    t &&
    (!new Decimal(t.openingDebit).eq(t.openingCredit) ||
      !new Decimal(t.periodDebit).eq(t.periodCredit) ||
      !new Decimal(t.closingDebit).eq(t.closingCredit));

  const setRange = (r: { from: string; to: string }) => {
    const next = new URLSearchParams(params);
    if (r.from) next.set('from', r.from);
    if (r.to) next.set('to', r.to);
    setParams(next, { replace: true });
  };

  const openLedger = (row: TrialBalanceRow) => {
    if (row.isGroup) return;
    navigate(`/reports/general-ledger?${new URLSearchParams({ accountId: row.accountId, from, to })}`);
  };

  return (
    <div className="max-w-7xl">
      <div className="print:hidden">
        <PageHeader
          title="Гүйлгээ баланс"
          subtitle="Зөвхөн батлагдсан бичилтээр. Дэд дансны мөр дээр дарж ерөнхий дэвтрийг нээнэ."
          actions={
            <ExportButtons disabled={!data} getTable={() => ({
                title: 'Гүйлгээ баланс',
                period: `${formatDate(from)} – ${formatDate(to)}`,
                fileSuffix: [from, to],
                columns: [
                  { header: 'Код', key: 'code', width: 12 },
                  { header: 'Дансны нэр', key: 'name', width: 40 },
                  ...COLS.map((c, i) => ({ header: (i < 2 ? 'Эхний ' : i < 4 ? 'Гүйлгээ ' : 'Эцсийн ') + (i % 2 === 0 ? 'дебит' : 'кредит'), key: c, type: 'money' as const })),
                ],
                rows: rows.map((r) => ({ values: { ...r }, level: r.level })),
                totals: t ? [{ name: 'Нийт дүн', ...t }] : [],
              })} />
          }
        />
      </div>

      {/* Хэвлэх үеийн гарчиг */}
      <div className="mb-3 hidden text-center print:block">
        <div className="text-sm">{company?.name}</div>
        <h1 className="text-lg font-bold">ГҮЙЛГЭЭ БАЛАНС</h1>
        <div className="text-sm">
          {formatDate(from)} – {formatDate(to)}
        </div>
      </div>

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-3 print:hidden">
          <DateRangeFields value={{ from, to }} onChange={setRange} />
          <Checkbox label="Хөдөлгөөнгүй дансыг нуух" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
        </div>

        {rangeError ? (
          <ErrorAlert className="m-3" error={rangeError} />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data || rows.length === 0 ? (
          <EmptyState title="Энэ хугацаанд гүйлгээ алга" icon={<Scale className="size-8" />}>
            {hideZero ? 'Хөдөлгөөнгүй дансыг харуулах бол шүүлтүүрийг арилгана уу.' : undefined}
          </EmptyState>
        ) : (
          <>
            {unbalanced && (
              <InfoAlert tone="amber" className="m-3 print:hidden">
                Анхааруулга: дебит, кредитийн нийлбэр тэнцэхгүй байна.
              </InfoAlert>
            )}
            <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
              <table className="w-full text-sm print:text-[10px]">
                <thead className="text-xs font-medium text-slate-600">
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th rowSpan={2} className="w-24 border-r border-slate-200 px-2 py-1.5 text-left align-bottom">
                      Код
                    </th>
                    <th rowSpan={2} className="border-r border-slate-200 px-2 py-1.5 text-left align-bottom">
                      Дансны нэр
                    </th>
                    <th colSpan={2} className="border-r border-slate-200 px-2 py-1.5 text-center">
                      Эхний үлдэгдэл
                    </th>
                    <th colSpan={2} className="border-r border-slate-200 px-2 py-1.5 text-center">
                      Гүйлгээ
                    </th>
                    <th colSpan={2} className="px-2 py-1.5 text-center">
                      Эцсийн үлдэгдэл
                    </th>
                  </tr>
                  <tr className="border-b border-slate-300 bg-slate-50">
                    {COLS.map((c, i) => (
                      <th key={c} className={cn('w-32 px-2 py-1 text-right', i % 2 === 1 && i < 5 && 'border-r border-slate-200')}>
                        {i % 2 === 0 ? 'Дебит' : 'Кредит'}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.accountId}
                      onClick={() => openLedger(r)}
                      title={r.isGroup ? undefined : 'Ерөнхий дэвтэр нээх'}
                      className={cn(
                        'border-b border-slate-100',
                        r.isGroup ? 'bg-slate-50/70 font-semibold text-slate-900' : 'cursor-pointer hover:bg-blue-50/60',
                      )}
                    >
                      <td className="border-r border-slate-100 px-2 py-1 font-mono text-xs whitespace-nowrap">
                        <span style={{ paddingLeft: r.level * 12 }}>{r.code}</span>
                      </td>
                      <td className="border-r border-slate-100 px-2 py-1">
                        <span className="block" style={{ paddingLeft: r.level * 16 }}>
                          {r.name}
                        </span>
                      </td>
                      {COLS.map((c, i) => (
                        <td key={c} className={cn('px-2 py-1 text-right', i % 2 === 1 && i < 5 && 'border-r border-slate-100')}>
                          <Amount value={r[c]} blankZero />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {t && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-400 bg-slate-100 font-bold text-slate-900">
                      <td colSpan={2} className="border-r border-slate-200 px-2 py-2 text-right">
                        Нийт дүн
                      </td>
                      {COLS.map((c, i) => (
                        <td key={c} className={cn('px-2 py-2 text-right', i % 2 === 1 && i < 5 && 'border-r border-slate-200')}>
                          <Amount value={t[c]} />
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
