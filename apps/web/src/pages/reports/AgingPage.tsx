import { ExportButtons } from '@/components/ExportButtons';
import { Fragment, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown, ChevronRight, Clock } from 'lucide-react';
import { AgingBucketLabel, type AgingBucket, type InvoiceKind } from '@sanhuu/shared';
import { useAgingReport, useCurrentCompany, useInvoicingSettings } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { invoicePath } from '@/lib/invoicing';
import { PartnerPicker } from '@/components/PartnerPicker';
import { PrintTitle } from '@/components/statements';
import { Card, EmptyState, ErrorAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, startOfYear, today } from '@/lib/dates';

const BUCKETS: AgingBucket[] = ['current', 'days1to30', 'days31to60', 'days61to90', 'over90'];

export const ReceivablesAgingPage = () => <AgingPage kind="sales" />;
export const PayablesAgingPage = () => <AgingPage kind="purchase" />;

function AgingPage({ kind }: { kind: InvoiceKind }) {
  const sales = kind === 'sales';
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const settingsQ = useInvoicingSettings();
  const asOf = isValidIsoDate(params.get('asOf')) ? params.get('asOf')! : today();
  const partnerId = params.get('partnerId') ?? '';
  const [open, setOpen] = useState<Set<string>>(new Set());

  const query = useMemo(() => ({ kind, asOf, ...(partnerId ? { partnerId } : {}) }), [kind, asOf, partnerId]);
  const { data, isLoading, error, refetch, isFetching } = useAgingReport(query);
  const partyAccountId = (sales ? settingsQ.data?.arAccount : settingsQ.data?.apAccount)?.id;
  const title = sales ? 'Авлагын насжилт' : 'Өглөгийн насжилт';

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const statementLink = (pid: string) =>
    partyAccountId
      ? `/reports/statement?${new URLSearchParams({ partnerId: pid, accountId: partyAccountId, from: startOfYear(asOf), to: asOf })}`
      : null;

  return (
    <div className="max-w-7xl">
      <div className="print:hidden">
        <PageHeader
          title={title}
          subtitle={`${sales ? 'Худалдан авагчийн' : 'Нийлүүлэгчийн'} төлөгдөөгүй нэхэмжлэхийг төлөх хугацаа хэтэрсэн хоногоор`}
          actions={
            <ExportButtons disabled={!data} getTable={() => ({
                title,
                period: `${formatDate(asOf)}-ны байдлаар`,
                fileSuffix: [asOf],
                columns: [
                  { header: sales ? 'Худалдан авагч / нэхэмжлэх' : 'Нийлүүлэгч / нэхэмжлэх', key: 'name', width: 45 },
                  { header: 'Регистр', key: 'reg', width: 14 },
                  { header: 'Нэхэмжлэх огноо', key: 'date', type: 'date' as const },
                  { header: 'Төлөх хугацаа', key: 'due', type: 'date' as const },
                  ...BUCKETS.map((b) => ({ header: AgingBucketLabel[b], key: b, type: 'money' as const })),
                  { header: 'Нийт', key: 'total', type: 'money' as const },
                ],
                rows: data!.rows.flatMap((r) => [
                  { values: { name: r.partnerName, reg: r.registrationNumber, ...Object.fromEntries(BUCKETS.map((b) => [b, r[b]])), total: r.total } },
                  ...r.invoices.map((i) => ({
                    values: { name: i.number, date: i.date, due: i.dueDate, [i.bucket]: i.outstanding, total: i.outstanding },
                    level: 1,
                  })),
                ]),
                totals: [{ name: 'Нийт дүн', ...Object.fromEntries(BUCKETS.map((b) => [b, data!.totals[b]])), total: data!.totals.total }],
              })} />
          }
        />
      </div>
      <PrintTitle company={company?.name} title={title} subtitle={`${formatDate(asOf)}-ний байдлаар`} />

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Огноо (байдлаар)</span>
            <Input type="date" className="w-40" value={asOf} onChange={(e) => setParam({ asOf: e.target.value })} />
          </label>
          <label className="flex w-64 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">{sales ? 'Худалдан авагч' : 'Нийлүүлэгч'}</span>
            <PartnerPicker
              value={partnerId}
              role={sales ? 'customer' : 'supplier'}
              allowCreate={false}
              placeholder="Бүгд"
              onChange={(p) => setParam({ partnerId: p?.id ?? '' })}
            />
          </label>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title={`${sales ? 'Авлага' : 'Өглөг'} үлдэгдэлтэй нэхэмжлэх алга`} icon={<Clock className="size-8" />}>
            Батлагдсан, төлөгдөөгүй нэхэмжлэх энд гарна.
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm print:text-[10px]">
              <thead className="text-xs font-medium text-slate-600">
                <tr className="border-b border-slate-300 bg-slate-50">
                  <th className="px-2 py-2 text-left">{sales ? 'Худалдан авагч' : 'Нийлүүлэгч'}</th>
                  <th className="w-24 px-2 py-2 text-left">Регистр</th>
                  {BUCKETS.map((b) => (
                    <th key={b} className="w-32 px-2 py-2 text-right">
                      {AgingBucketLabel[b]}
                    </th>
                  ))}
                  <th className="w-32 px-2 py-2 text-right">Нийт</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => {
                  const expanded = open.has(r.partnerId);
                  const link = statementLink(r.partnerId);
                  return (
                    <Fragment key={r.partnerId}>
                      <tr className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="px-2 py-1.5">
                          <button
                            type="button"
                            className="mr-1 inline-flex align-middle text-slate-400 hover:text-slate-700 print:hidden"
                            aria-label={expanded ? 'Нэхэмжлэхүүдийг хураах' : 'Нэхэмжлэхүүдийг харах'}
                            onClick={() => toggle(r.partnerId)}
                          >
                            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                          </button>
                          {link ? (
                            <Link to={link} className="font-medium hover:text-blue-700 hover:underline" title="Тооцоо нийлсэн акт харах">
                              {r.partnerName}
                            </Link>
                          ) : (
                            r.partnerName
                          )}
                        </td>
                        <td className="px-2 py-1.5 font-mono text-xs">{r.registrationNumber}</td>
                        {BUCKETS.map((b) => (
                          <td key={b} className={cn('px-2 py-1.5 text-right', b === 'over90' && 'text-red-700')}>
                            <Amount value={r[b]} blankZero />
                          </td>
                        ))}
                        <td className="px-2 py-1.5 text-right font-semibold">
                          <Amount value={r.total} />
                        </td>
                      </tr>
                      {expanded &&
                        r.invoices.map((i) => (
                          <tr key={i.invoiceId} className="border-b border-slate-100 bg-slate-50/60 text-xs text-slate-600">
                            <td className="py-1 pr-2 pl-9">
                              <Link to={invoicePath(kind, i.invoiceId)} className="font-mono text-blue-700 hover:underline">
                                {i.number}
                              </Link>{' '}
                              · {formatDate(i.date)} · хугацаа {formatDate(i.dueDate)}
                              {i.daysPastDue > 0 && <span className="ml-1 text-red-700">({i.daysPastDue} хоног хэтэрсэн)</span>}
                            </td>
                            <td />
                            {BUCKETS.map((b) => (
                              <td key={b} className="px-2 py-1 text-right">
                                {i.bucket === b && <Amount value={i.outstanding} />}
                              </td>
                            ))}
                            <td className="px-2 py-1 text-right">
                              <Amount value={i.outstanding} />
                            </td>
                          </tr>
                        ))}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-400 bg-slate-100 font-bold text-slate-900">
                  <td colSpan={2} className="px-2 py-2 text-right">
                    Нийт дүн
                  </td>
                  {BUCKETS.map((b) => (
                    <td key={b} className="px-2 py-2 text-right">
                      <Amount value={data.totals[b]} />
                    </td>
                  ))}
                  <td className="px-2 py-2 text-right">
                    <Amount value={data.totals.total} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
