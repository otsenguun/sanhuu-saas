import { ExportButtons } from '@/components/ExportButtons';
import { Fragment, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { HandCoins } from 'lucide-react';
import { sumMoney, type PartnerBalanceRow } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, usePartnerBalances } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Amount, DateRangeFields } from '@/components/ledger';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Card, EmptyState, ErrorAlert, PageHeader, PageLoader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, startOfYear, today } from '@/lib/dates';

const COLS = ['openingDebit', 'openingCredit', 'periodDebit', 'periodCredit', 'closingDebit', 'closingCredit'] as const;
type ColKey = (typeof COLS)[number];

type Group = { accountId: string; accountCode: string; accountName: string; rows: PartnerBalanceRow[]; subtotal: Record<ColKey, string> };

/** Мөрүүдийг (данс → харилцагч эрэмбэтэй) дансаар бүлэглэж дэд дүн гаргана */
function groupByAccount(rows: PartnerBalanceRow[]): Group[] {
  const groups: Group[] = [];
  for (const r of rows) {
    let g = groups[groups.length - 1];
    if (!g || g.accountId !== r.accountId) {
      g = { accountId: r.accountId, accountCode: r.accountCode, accountName: r.accountName, rows: [], subtotal: {} as Record<ColKey, string> };
      groups.push(g);
    }
    g.rows.push(r);
  }
  for (const g of groups) for (const c of COLS) g.subtotal[c] = sumMoney(g.rows.map((r) => r[c]));
  return groups;
}

/** Авлага, өглөгийн товчоо: харилцагчтай мөрүүдийг данс × харилцагчаар */
export function PartnerBalancesPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const accountsQ = useAccounts();

  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : startOfYear();
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : today();
  const accountId = params.get('accountId') ?? '';
  const partnerId = params.get('partnerId') ?? '';
  const rangeError = from > to ? 'Эхлэх огноо дуусах огнооноос хойш байна' : null;
  const query = useMemo(
    () => (rangeError ? null : { from, to, ...(accountId ? { accountId } : {}), ...(partnerId ? { partnerId } : {}) }),
    [from, to, accountId, partnerId, rangeError],
  );
  const { data, isLoading, error, refetch, isFetching } = usePartnerBalances(query);
  const groups = useMemo(() => groupByAccount(data?.rows ?? []), [data]);
  const accountOptions = useMemo(() => (accountsQ.data ?? []).filter((a) => a.isActive), [accountsQ.data]);
  const partnerName = data?.rows.find((r) => r.partnerId === partnerId)?.partnerName ?? null;

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const amountCells = (r: Record<ColKey, string>, blankZero: boolean, cls = 'py-1') =>
    COLS.map((c, i) => (
      <td key={c} className={cn('px-2 text-right', cls, i % 2 === 1 && i < 5 && 'border-r border-slate-100')}>
        <Amount value={r[c]} blankZero={blankZero} />
      </td>
    ));

  return (
    <div className="max-w-7xl">
      <div className="print:hidden">
        <PageHeader
          title="Авлага, өглөгийн товчоо"
          subtitle="Харилцагчтай бичигдсэн гүйлгээгээр, данс × харилцагчаар (батлагдсан бичилтээр)"
          actions={
            <ExportButtons disabled={!data} getTable={() => ({
                title: 'Авлага, өглөгийн товчоо',
                period: `${formatDate(from)} – ${formatDate(to)}`,
                fileSuffix: [from, to],
                columns: [
                  { header: 'Данс / Харилцагч', key: 'name', width: 45 },
                  ...COLS.map((c, i) => ({ header: (i < 2 ? 'Эхний ' : i < 4 ? 'Гүйлгээ ' : 'Эцсийн ') + (i % 2 === 0 ? 'дебит' : 'кредит'), key: c, type: 'money' as const })),
                ],
                rows: groups.flatMap((g) => [
                  { values: { name: `${g.accountCode} ${g.accountName}` } },
                  ...g.rows.map((r) => ({ values: { ...r, name: r.partnerName }, level: 1 })),
                  { values: { ...g.subtotal, name: `${g.accountCode} дансны дүн` } },
                ]),
                totals: data ? [{ ...data.totals, name: 'Нийт дүн' }] : [],
              })} />
          }
        />
      </div>

      <div className="mb-3 hidden text-center print:block">
        <div className="text-sm">{company?.name}</div>
        <h1 className="text-lg font-bold">АВЛАГА, ӨГЛӨГИЙН ТОВЧОО</h1>
        <div className="text-sm">
          {formatDate(from)} – {formatDate(to)}
        </div>
      </div>

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <DateRangeFields value={{ from, to }} onChange={(r) => setParam({ from: r.from, to: r.to })} />
          <label className="flex w-64 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Данс</span>
            <AccountPicker
              options={accountOptions}
              allAccounts={accountsQ.data}
              value={accountId}
              onChange={(id) => setParam({ accountId: id })}
              placeholder="Бүх данс"
              className="h-9"
            />
          </label>
          <label className="flex w-64 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Харилцагч</span>
            <PartnerPicker
              value={partnerId}
              label={partnerName}
              allowCreate={false}
              placeholder="Бүх харилцагч"
              onChange={(p) => setParam({ partnerId: p?.id ?? '' })}
            />
          </label>
        </div>

        {rangeError ? (
          <ErrorAlert className="m-3" error={rangeError} />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title="Харилцагчтай гүйлгээ, үлдэгдэл алга" icon={<HandCoins className="size-8" />}>
            Журналын бичилт, мөнгөн баримтад харилцагч сонгосон мөрүүд энд гарна.
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm print:text-[10px]">
              <thead className="text-xs font-medium text-slate-600">
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th rowSpan={2} className="border-r border-slate-200 px-2 py-1.5 text-left align-bottom">
                    Харилцагч
                  </th>
                  <th rowSpan={2} className="w-28 border-r border-slate-200 px-2 py-1.5 text-left align-bottom">
                    Регистр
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
                {groups.map((g) => (
                  <Fragment key={g.accountId}>
                    <tr className="border-b border-slate-200 bg-slate-50/70">
                      <td colSpan={8} className="px-2 py-1.5 font-semibold text-slate-900">
                        <span className="font-mono text-xs">{g.accountCode}</span> {g.accountName}
                      </td>
                    </tr>
                    {g.rows.map((r) => (
                      <tr key={`${r.accountId}-${r.partnerId}`} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="border-r border-slate-100 py-1 pr-2 pl-6">{r.partnerName}</td>
                        <td className="border-r border-slate-100 px-2 py-1 font-mono text-xs">{r.registrationNumber}</td>
                        {amountCells(r, true)}
                      </tr>
                    ))}
                    <tr className="border-b border-slate-300 font-semibold text-slate-800">
                      <td colSpan={2} className="border-r border-slate-100 px-2 py-1.5 text-right text-xs">
                        {g.accountCode} дансны дүн
                      </td>
                      {amountCells(g.subtotal, false, 'py-1.5')}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-400 bg-slate-100 font-bold text-slate-900">
                  <td colSpan={2} className="border-r border-slate-200 px-2 py-2 text-right">
                    Нийт дүн
                  </td>
                  {amountCells(data.totals, false, 'py-2')}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
