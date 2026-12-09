import { ExportButtons } from '@/components/ExportButtons';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BookText } from 'lucide-react';
import { AccountTypeLabel, sumMoney } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useGeneralLedger } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Amount, DateRangeFields } from '@/components/ledger';
import { Card, EmptyState, ErrorAlert, PageHeader, PageLoader } from '@/components/ui';
import { formatDate, isValidIsoDate, startOfYear, today } from '@/lib/dates';
import { cn } from '@/lib/cn';

export function GeneralLedgerPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const accountsQ = useAccounts();

  const accountId = params.get('accountId') ?? '';
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : startOfYear();
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : today();
  const rangeError = from > to ? 'Эхлэх огноо дуусах огнооноос хойш байна' : null;

  const options = useMemo(() => (accountsQ.data ?? []).filter((a) => !a.isGroup), [accountsQ.data]);
  const queryParams = useMemo(() => (accountId && !rangeError ? { accountId, from, to } : null), [accountId, from, to, rangeError]);
  const { data, isLoading, error, refetch, isFetching } = useGeneralLedger(queryParams);

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const account = data?.account;
  const sideLabel = account ? (account.normalBalance === 'debit' ? 'Дт' : 'Кт') : '';
  const periodDebit = data ? sumMoney(data.lines.map((l) => l.debit)) : '0.00';
  const periodCredit = data ? sumMoney(data.lines.map((l) => l.credit)) : '0.00';

  return (
    <div className="max-w-7xl">
      <div className="print:hidden">
        <PageHeader
          title="Ерөнхий дэвтэр"
          subtitle="Дансны гүйлгээ, үлдэгдэл (зөвхөн батлагдсан бичилт)"
          actions={
            <ExportButtons disabled={!data} getTable={() => ({
                title: 'Ерөнхий дэвтэр',
                period: `${account ? `${account.code} ${account.name}, ` : ''}${formatDate(from)} – ${formatDate(to)}`,
                fileSuffix: [account?.code ?? '', from, to],
                columns: [
                  { header: 'Огноо', key: 'date', type: 'date' as const },
                  { header: 'Дугаар', key: 'num', width: 16 },
                  { header: 'Гүйлгээний утга', key: 'desc', width: 50 },
                  { header: 'Дебит', key: 'debit', type: 'money' as const },
                  { header: 'Кредит', key: 'credit', type: 'money' as const },
                  { header: `Үлдэгдэл (${sideLabel})`, key: 'balance', type: 'money' as const },
                ],
                rows: [
                  { values: { date: data!.from, desc: 'Эхний үлдэгдэл', balance: data!.openingBalance } },
                  ...data!.lines.map((l) => ({ values: { date: l.date, num: l.entryNumber, desc: l.description, debit: l.debit, credit: l.credit, balance: l.balance } })),
                ],
                totals: [
                  { desc: 'Үеийн нийт дүн', debit: periodDebit, credit: periodCredit },
                  { date: data!.to, desc: 'Эцсийн үлдэгдэл', balance: data!.closingBalance },
                ],
              })} />
          }
        />
      </div>

      <div className="mb-3 hidden text-center print:block">
        <div className="text-sm">{company?.name}</div>
        <h1 className="text-lg font-bold">ЕРӨНХИЙ ДЭВТЭР</h1>
        {account && (
          <div className="text-sm font-semibold">
            {account.code} {account.name}
          </div>
        )}
        <div className="text-sm">
          {formatDate(from)} – {formatDate(to)}
        </div>
      </div>

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <label className="flex w-96 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Данс</span>
            <AccountPicker
              options={options}
              allAccounts={accountsQ.data}
              value={accountId}
              onChange={(id) => update({ accountId: id })}
              className="h-9"
              disabled={accountsQ.isLoading}
              autoFocus={!accountId}
            />
          </label>
          <DateRangeFields value={{ from, to }} onChange={(r) => update({ from: r.from, to: r.to })} />
        </div>

        {!accountId ? (
          <EmptyState title="Данс сонгоно уу" icon={<BookText className="size-8" />}>
            Дансны код эсвэл нэрээр хайж сонгоно уу.
          </EmptyState>
        ) : rangeError ? (
          <ErrorAlert className="m-3" error={rangeError} />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : data && account ? (
          <div className={cn('transition-opacity', isFetching && 'opacity-60')}>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm print:hidden">
              <div className="font-semibold text-slate-900">
                <span className="font-mono">{account.code}</span> {account.name}
              </div>
              <div className="text-slate-600">{AccountTypeLabel[account.type]}</div>
              <div className="text-slate-600">Хэвийн үлдэгдэл: {account.normalBalance === 'debit' ? 'Дебит' : 'Кредит'}</div>
              {!account.isActive && <div className="text-amber-700">Идэвхгүй данс</div>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm print:text-[10px]">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-50 text-left text-xs font-medium text-slate-600">
                    <th className="w-28 px-3 py-2">Огноо</th>
                    <th className="w-36 px-3 py-2">Дугаар</th>
                    <th className="px-3 py-2">Гүйлгээний утга</th>
                    <th className="w-36 px-3 py-2 text-right">Дебит</th>
                    <th className="w-36 px-3 py-2 text-right">Кредит</th>
                    <th className="w-40 px-3 py-2 text-right">Үлдэгдэл ({sideLabel})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50/70 font-medium">
                    <td className="px-3 py-1.5 tabular-nums">{formatDate(data.from)}</td>
                    <td />
                    <td className="px-3 py-1.5">Эхний үлдэгдэл</td>
                    <td />
                    <td />
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={data.openingBalance} />
                    </td>
                  </tr>
                  {data.lines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-sm text-slate-500">
                        Энэ хугацаанд гүйлгээ алга
                      </td>
                    </tr>
                  ) : (
                    data.lines.map((l, i) => (
                      <tr key={`${l.entryId}-${i}`} className="hover:bg-slate-50">
                        <td className="px-3 py-1.5 tabular-nums">{formatDate(l.date)}</td>
                        <td className="px-3 py-1.5 font-mono text-xs">
                          <Link to={`/journal/${l.entryId}`} className="text-blue-700 hover:underline print:text-inherit">
                            {l.entryNumber}
                          </Link>
                        </td>
                        <td className="px-3 py-1.5">{l.description}</td>
                        <td className="px-3 py-1.5 text-right">
                          <Amount value={l.debit} blankZero />
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Amount value={l.credit} blankZero />
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Amount value={l.balance} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                    <td colSpan={3} className="px-3 py-1.5 text-right text-xs text-slate-600">
                      Гүйлгээний дүн
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={periodDebit} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={periodCredit} />
                    </td>
                    <td />
                  </tr>
                  <tr className="bg-slate-100 font-bold text-slate-900">
                    <td className="px-3 py-2 tabular-nums">{formatDate(data.to)}</td>
                    <td />
                    <td className="px-3 py-2">Эцсийн үлдэгдэл</td>
                    <td />
                    <td />
                    <td className="px-3 py-2 text-right">
                      <Amount value={data.closingBalance} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
