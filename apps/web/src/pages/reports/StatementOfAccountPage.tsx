import { ExportButtons } from '@/components/ExportButtons';
import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Scale } from 'lucide-react';
import Decimal from 'decimal.js';
import { AccountStatementLineKindLabel, formatMoney, type StatementLine } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useInvoicingSettings, useStatementOfAccount } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Amount, DateRangeFields } from '@/components/ledger';
import { invoiceKindFromNumber, invoicePath } from '@/lib/invoicing';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Badge, Card, EmptyState, ErrorAlert, InfoAlert, PageHeader, PageLoader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, startOfYear, today } from '@/lib/dates';

/** Баримтын холбоос: нэхэмжлэх, мөнгөн баримт, эс бөгөөс журналын бичилт */
function lineLink(l: StatementLine): { to: string; label: string } {
  if ((l.kind === 'invoice' || l.kind === 'invoice_cancel') && l.documentId) {
    const k = invoiceKindFromNumber(l.documentNumber);
    if (k) return { to: invoicePath(k, l.documentId), label: l.documentNumber ?? l.entryNumber };
  }
  if ((l.kind === 'payment' || l.kind === 'payment_cancel') && l.documentId) {
    return { to: `/treasury/documents/${l.documentId}`, label: l.documentNumber ?? l.entryNumber };
  }
  return { to: `/journal/${l.entryId}`, label: l.entryNumber };
}

/** Дебит/Кредит талбарт харуулах: эхний/эцсийн үлдэгдэл */
const side = (debit: string, credit: string): { label: string; value: string } => {
  const d = new Decimal(debit);
  const c = new Decimal(credit);
  return d.gte(c) ? { label: 'Дт', value: d.minus(c).toFixed(2) } : { label: 'Кт', value: c.minus(d).toFixed(2) };
};

export function StatementOfAccountPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const accountsQ = useAccounts();
  const settingsQ = useInvoicingSettings();

  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : startOfYear();
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : today();
  const partnerId = params.get('partnerId') ?? '';
  const accountId = params.get('accountId') ?? '';
  const rangeError = from > to ? 'Эхлэх огноо дуусах огнооноос хойш байна' : null;

  // Данс сонгоогүй бол анхдагч авлагын данс
  const defaultAccountId = settingsQ.data?.arAccount?.id ?? '';
  useEffect(() => {
    if (!accountId && defaultAccountId) {
      const next = new URLSearchParams(params);
      next.set('accountId', defaultAccountId);
      setParams(next, { replace: true });
    }
  }, [accountId, defaultAccountId, params, setParams]);

  const query = useMemo(
    () => (partnerId && accountId && !rangeError ? { partnerId, accountId, from, to } : null),
    [partnerId, accountId, from, to, rangeError],
  );
  const { data, isLoading, error, refetch, isFetching } = useStatementOfAccount(query);

  const accountOptions = useMemo(() => (accountsQ.data ?? []).filter((a) => a.isActive && !a.isGroup), [accountsQ.data]);
  const quickAccounts = [settingsQ.data?.arAccount, settingsQ.data?.apAccount].filter((a) => !!a);

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const opening = data ? side(data.openingDebit, data.openingCredit) : null;
  const closing = data ? side(data.closingDebit, data.closingCredit) : null;

  return (
    <div className="max-w-6xl">
      <div className="print:hidden">
        <PageHeader
          title="Тооцоо нийлсэн акт"
          subtitle="Харилцагчтай хийсэн тооцооны үлдэгдэл, гүйлгээ (батлагдсан бичилтээр)"
          actions={
            <ExportButtons disabled={!data} getTable={() => ({
                title: 'Тооцоо нийлсэн акт',
                period: `${data!.partner.name}, ${data!.account.code} ${data!.account.name}, ${formatDate(data!.from)} – ${formatDate(data!.to)}`,
                fileSuffix: [data!.partner.name, from, to],
                columns: [
                  { header: 'Огноо', key: 'date', type: 'date' as const },
                  { header: 'Баримт', key: 'num', width: 16 },
                  { header: 'Төрөл', key: 'kind', width: 18 },
                  { header: 'Гүйлгээний утга', key: 'desc', width: 50 },
                  { header: 'Дебит', key: 'debit', type: 'money' as const },
                  { header: 'Кредит', key: 'credit', type: 'money' as const },
                  { header: 'Үлдэгдэл (Дт +, Кт −)', key: 'balance', type: 'money' as const },
                ],
                rows: [
                  {
                    values: {
                      date: data!.from,
                      desc: 'Эхний үлдэгдэл',
                      debit: data!.openingDebit,
                      credit: data!.openingCredit,
                      balance: new Decimal(data!.openingDebit).minus(data!.openingCredit).toFixed(2),
                    },
                  },
                  ...data!.lines.map((l) => ({
                    values: {
                      date: l.date,
                      num: l.entryNumber,
                      kind: AccountStatementLineKindLabel[l.kind],
                      desc: l.description + (l.allocatedInvoices.length > 0 ? ` (тулгасан: ${l.allocatedInvoices.join(', ')})` : ''),
                      debit: l.debit,
                      credit: l.credit,
                      balance: l.balance,
                    },
                  })),
                ],
                totals: [
                  { desc: 'Үеийн нийт дүн', debit: data!.totalDebit, credit: data!.totalCredit },
                  {
                    date: data!.to,
                    desc: 'Эцсийн үлдэгдэл',
                    debit: data!.closingDebit,
                    credit: data!.closingCredit,
                    balance: new Decimal(data!.closingDebit).minus(data!.closingCredit).toFixed(2),
                  },
                ],
              })} />
          }
        />
      </div>

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <label className="flex w-64 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Харилцагч</span>
            <PartnerPicker value={partnerId} allowCreate={false} placeholder="Харилцагч сонгох…" onChange={(p) => setParam({ partnerId: p?.id ?? '' })} />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Данс</span>
            <div className="flex items-center gap-1">
              <div className="w-64">
                <AccountPicker
                  options={accountOptions}
                  allAccounts={accountsQ.data}
                  value={accountId}
                  onChange={(id) => setParam({ accountId: id })}
                  placeholder="Данс сонгох…"
                  className="h-9"
                />
              </div>
              {quickAccounts.map((a, i) => (
                <button
                  key={a!.id}
                  type="button"
                  onClick={() => setParam({ accountId: a!.id })}
                  className={cn(
                    'h-8 rounded-md border px-2 text-xs font-medium',
                    a!.id === accountId ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  {i === 0 ? 'Авлага' : 'Өглөг'}
                </button>
              ))}
            </div>
          </div>
          <DateRangeFields value={{ from, to }} onChange={(r) => setParam({ from: r.from, to: r.to })} />
        </div>

        {rangeError ? (
          <ErrorAlert className="m-3" error={rangeError} />
        ) : !query ? (
          <EmptyState title="Харилцагч, данс сонгоно уу" icon={<Scale className="size-8" />}>
            Сонгосны дараа тооцооны акт гарна.
          </EmptyState>
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : data ? (
          <div className={cn('p-3 transition-opacity print:p-0', isFetching && 'opacity-60')}>
            <div className="print-portrait mb-3 hidden text-center print:block">
              <div className="text-sm">{company?.name}</div>
              <h1 className="text-lg font-bold uppercase">Тооцоо нийлсэн акт</h1>
              <div className="text-sm">
                {formatDate(data.from)} – {formatDate(data.to)}
              </div>
            </div>
            <p className="mb-3 text-sm text-slate-700">
              <b>{company?.name}</b> (РД {company?.registrationNumber}) болон <b>{data.partner.name}</b>
              {data.partner.registrationNumber && <> (РД {data.partner.registrationNumber})</>} хооронд{' '}
              <span className="font-mono text-xs">{data.account.code}</span> {data.account.name} дансны {formatDate(data.from)} – {formatDate(data.to)}-ны
              тооцоо:
            </p>
            {data.lines.length === 0 && new Decimal(data.openingDebit).plus(data.openingCredit).isZero() && (
              <InfoAlert className="mb-3">Энэ хугацаанд гүйлгээ, үлдэгдэл алга.</InfoAlert>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm print:text-[10px]">
                <thead className="text-xs font-medium text-slate-600">
                  <tr className="border-b border-slate-300 bg-slate-50">
                    <th className="w-24 px-2 py-1.5 text-left">Огноо</th>
                    <th className="w-36 px-2 py-1.5 text-left">Баримт</th>
                    <th className="w-32 px-2 py-1.5 text-left">Төрөл</th>
                    <th className="px-2 py-1.5 text-left">Гүйлгээний утга</th>
                    <th className="w-32 px-2 py-1.5 text-right">Дебит</th>
                    <th className="w-32 px-2 py-1.5 text-right">Кредит</th>
                    <th className="w-36 px-2 py-1.5 text-right">Үлдэгдэл</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-medium">
                    <td colSpan={4} className="px-2 py-1.5">
                      Эхний үлдэгдэл ({formatDate(data.from)})
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Amount value={data.openingDebit} blankZero />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Amount value={data.openingCredit} blankZero />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {opening!.label} {formatMoney(opening!.value)}
                    </td>
                  </tr>
                  {data.lines.map((l, i) => {
                    const link = lineLink(l);
                    const bal = new Decimal(l.balance);
                    return (
                      <tr key={`${l.entryId}-${i}`} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="px-2 py-1 whitespace-nowrap tabular-nums">{formatDate(l.date)}</td>
                        <td className="px-2 py-1 font-mono text-xs">
                          <Link to={link.to} className="text-blue-700 hover:underline print:text-black">
                            {link.label}
                          </Link>
                        </td>
                        <td className="px-2 py-1">
                          <Badge tone={l.kind.endsWith('cancel') ? 'red' : l.kind.startsWith('payment') ? 'green' : 'blue'}>
                            {AccountStatementLineKindLabel[l.kind]}
                          </Badge>
                        </td>
                        <td className="px-2 py-1">
                          {l.description}
                          {l.allocatedInvoices.length > 0 && (
                            <span className="ml-1 text-xs text-slate-500">(тулгасан: {l.allocatedInvoices.join(', ')})</span>
                          )}
                        </td>
                        <td className="px-2 py-1 text-right">
                          <Amount value={l.debit} blankZero />
                        </td>
                        <td className="px-2 py-1 text-right">
                          <Amount value={l.credit} blankZero />
                        </td>
                        <td className="px-2 py-1 text-right whitespace-nowrap tabular-nums">
                          {bal.gte(0) ? 'Дт' : 'Кт'} {formatMoney(bal.abs())}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-semibold">
                    <td colSpan={4} className="px-2 py-1.5 text-right">
                      Гүйлгээний дүн
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Amount value={data.totalDebit} />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Amount value={data.totalCredit} />
                    </td>
                    <td />
                  </tr>
                  <tr className="border-t border-slate-400 bg-slate-100 font-bold">
                    <td colSpan={4} className="px-2 py-2 text-right">
                      Эцсийн үлдэгдэл ({formatDate(data.to)})
                    </td>
                    <td className="px-2 py-2 text-right">
                      <Amount value={data.closingDebit} blankZero />
                    </td>
                    <td className="px-2 py-2 text-right">
                      <Amount value={data.closingCredit} blankZero />
                    </td>
                    <td className="px-2 py-2 text-right">
                      {closing!.label} {formatMoney(closing!.value)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mt-10 hidden grid-cols-2 gap-x-12 text-[12px] print:grid">
              <div>
                <div className="font-semibold">{company?.name}</div>
                <div className="mt-8">Захирал: ____________________</div>
                <div className="mt-6">Нягтлан бодогч: ____________________</div>
                <div className="mt-6">Огноо: ____________________</div>
              </div>
              <div>
                <div className="font-semibold">{data.partner.name}</div>
                <div className="mt-8">Захирал: ____________________</div>
                <div className="mt-6">Нягтлан бодогч: ____________________</div>
                <div className="mt-6">Огноо: ____________________</div>
              </div>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
