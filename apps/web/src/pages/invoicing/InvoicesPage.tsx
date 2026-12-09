import { ExportButtons, fetchAllPages } from '@/components/ExportButtons';
import { api } from '@/api';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FileText, Plus } from 'lucide-react';
import {
  InvoiceKindLabel,
  InvoiceStatus,
  InvoiceStatusLabel,
  PaymentStatus,
  PaymentStatusLabel,
  sumMoney,
  type InvoiceKind,
} from '@sanhuu/shared';
import { useCurrentCompany, useInvoices } from '@/api/hooks';
import type { InvoiceListQuery } from '@/api/client';
import { Amount, DateRangeFields } from '@/components/ledger';
import { InvoiceStatusBadge, PaymentStatusBadge } from '@/components/invoicing';
import { invoicePath, isOverdue } from '@/lib/invoicing';
import { Pagination } from '@/components/Pagination';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Badge, Card, EmptyState, ErrorAlert, Input, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, today } from '@/lib/dates';
import { PAGE_SIZES } from '@/lib/pagination';
import { canWriteInvoicing } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export const SalesInvoicesPage = () => <InvoicesPage kind="sales" />;
export const PurchaseInvoicesPage = () => <InvoicesPage kind="purchase" />;

function InvoicesPage({ kind }: { kind: InvoiceKind }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const sales = kind === 'sales';
  const base = sales ? '/sales/invoices' : '/purchases/invoices';

  const partnerId = params.get('partnerId') ?? '';
  const statusParam = params.get('status');
  const status = InvoiceStatus.safeParse(statusParam).success ? (statusParam as InvoiceStatus) : undefined;
  const payParam = params.get('paymentStatus');
  const paymentStatus = PaymentStatus.safeParse(payParam).success ? (payParam as PaymentStatus) : undefined;
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : '';
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : '';
  const urlSearch = params.get('search') ?? '';
  const [searchText, setSearchText] = useState(urlSearch);
  const search = useDebouncedValue(searchText.trim(), 300);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 20;

  const query = useMemo<InvoiceListQuery>(
    () => ({
      partnerId: partnerId || undefined,
      status,
      paymentStatus,
      from: from || undefined,
      to: to || undefined,
      search: search || undefined,
      page,
      pageSize,
    }),
    [partnerId, status, paymentStatus, from, to, search, page, pageSize],
  );
  const { data, isLoading, error, refetch, isFetching } = useInvoices(kind, query);

  const update = (patch: Record<string, string | number | undefined>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '') next.delete(k);
      else next.set(k, String(v));
    }
    if (resetPage && !('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const items = data?.items ?? [];
  const t = today();
  const counted = items.filter((i) => i.status === 'posted');
  const totalNet = sumMoney(counted.map((i) => i.netAmount));
  const totalVat = sumMoney(counted.map((i) => i.vatAmount));
  const totalAll = sumMoney(counted.map((i) => i.totalAmount));
  const totalOutstanding = sumMoney(counted.map((i) => i.outstanding));
  const filtered = !!(partnerId || status || paymentStatus || from || to || search);
  const title = InvoiceKindLabel[kind];

  return (
    <div className="max-w-7xl">
      <PageHeader
        title={title}
        subtitle={sales ? 'Худалдан авагчид олгосон нэхэмжлэх, авлагын төлөлт' : 'Нийлүүлэгчээс ирсэн нэхэмжлэх, өглөгийн төлөлт'}
        actions={
          <>
            <ExportButtons
              disabled={!data || data.items.length === 0}
              getTable={async () => {
                const all = await fetchAllPages((p, ps) => api.listInvoices(kind, { ...query, page: p, pageSize: ps }));
                return {
                  title,
                  period: from || to ? `${from ? formatDate(from) : ''} – ${to ? formatDate(to) : ''}` : undefined,
                  fileSuffix: [from, to],
                  columns: [
                    { header: 'Огноо', key: 'date', type: 'date' as const },
                    { header: 'Дугаар', key: 'num', width: 16 },
                    { header: sales ? 'Худалдан авагч' : 'Нийлүүлэгч', key: 'partner', width: 32 },
                    { header: 'Нийлүүлэгчийн нэхэмжлэх №', key: 'sup', width: 18 },
                    { header: 'Төлөх хугацаа', key: 'due', type: 'date' as const },
                    { header: 'Цэвэр дүн', key: 'net', type: 'money' as const },
                    { header: 'НӨАТ', key: 'vat', type: 'money' as const },
                    { header: 'Нийт дүн', key: 'total', type: 'money' as const },
                    { header: 'Үлдэгдэл', key: 'out', type: 'money' as const },
                    { header: 'Төлөв', key: 'status', width: 14 },
                    { header: 'Төлбөрийн төлөв', key: 'pay', width: 16 },
                  ],
                  rows: all.map((i) => ({
                    values: {
                      date: i.date,
                      num: i.number ?? 'ноорог',
                      partner: i.partnerName,
                      sup: i.supplierInvoiceNumber,
                      due: i.dueDate,
                      net: i.netAmount,
                      vat: i.vatAmount,
                      total: i.totalAmount,
                      out: i.status === 'posted' ? i.outstanding : null,
                      status: InvoiceStatusLabel[i.status],
                      pay: PaymentStatusLabel[i.paymentStatus],
                    },
                  })),
                  totals: [
                    {
                      partner: `Нийт (${all.length})`,
                      net: sumMoney(all.map((i) => i.netAmount)),
                      vat: sumMoney(all.map((i) => i.vatAmount)),
                      total: sumMoney(all.map((i) => i.totalAmount)),
                    },
                  ],
                };
              }}
            />
            {canEdit && (
              <LinkButton to={`${base}/new`} variant="primary" icon={<Plus className="size-4" />}>
                Шинэ нэхэмжлэх
              </LinkButton>
            )}
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <label className="flex w-60 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">{sales ? 'Худалдан авагч' : 'Нийлүүлэгч'}</span>
            <PartnerPicker
              value={partnerId}
              role={sales ? 'customer' : 'supplier'}
              allowCreate={false}
              placeholder="Бүгд"
              onChange={(p) => update({ partnerId: p?.id ?? '' })}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={status ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-36">
              <option value="">Бүгд</option>
              {InvoiceStatus.options.map((s) => (
                <option key={s} value={s}>
                  {InvoiceStatusLabel[s]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлбөрийн төлөв</span>
            <Select value={paymentStatus ?? ''} onChange={(e) => update({ paymentStatus: e.target.value })} className="w-44">
              <option value="">Бүгд</option>
              {PaymentStatus.options.map((s) => (
                <option key={s} value={s}>
                  {PaymentStatusLabel[s]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <Input
              value={searchText}
              placeholder="Дугаар, лавлагаа, нэр"
              className="w-48"
              onChange={(e) => setSearchText(e.target.value)}
              onBlur={() => update({ search: searchText.trim() })}
            />
          </label>
          <DateRangeFields value={{ from, to }} allowEmpty onChange={(r) => update({ from: r.from, to: r.to })} />
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Нэхэмжлэх олдсонгүй" icon={<FileText className="size-8" />}>
            {filtered ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний нэхэмжлэхээ бичнэ үү.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-24 px-3 py-2">Огноо</th>
                  <th className="w-36 px-3 py-2">Дугаар</th>
                  <th className="px-3 py-2">{sales ? 'Худалдан авагч' : 'Нийлүүлэгч'}</th>
                  <th className="w-24 px-3 py-2">Төлөх хугацаа</th>
                  <th className="w-28 px-3 py-2 text-right">Цэвэр дүн</th>
                  <th className="w-24 px-3 py-2 text-right">НӨАТ</th>
                  <th className="w-32 px-3 py-2 text-right">Нийт дүн</th>
                  <th className="w-32 px-3 py-2 text-right">Үлдэгдэл</th>
                  <th className="w-40 px-3 py-2">Төлөв</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => {
                  const overdue = isOverdue(i, t);
                  return (
                    <tr
                      key={i.id}
                      onClick={() => navigate(invoicePath(kind, i.id))}
                      className={cn(
                        'cursor-pointer hover:bg-blue-50/50',
                        i.status === 'cancelled' && 'text-slate-400',
                        overdue && 'bg-red-50/70 hover:bg-red-50',
                      )}
                    >
                      <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(i.date)}</td>
                      <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                        <Link to={invoicePath(kind, i.id)} onClick={(ev) => ev.stopPropagation()} className="hover:text-blue-700 hover:underline">
                          {i.number ?? <span className="font-sans text-slate-400 italic">ноорог</span>}
                        </Link>
                      </td>
                      <td className="max-w-xs truncate px-3 py-1.5">
                        {i.partnerName}
                        {!sales && i.supplierInvoiceNumber && <span className="ml-2 text-xs text-slate-500">№ {i.supplierInvoiceNumber}</span>}
                      </td>
                      <td className={cn('px-3 py-1.5 whitespace-nowrap tabular-nums', overdue && 'font-medium text-red-700')}>{formatDate(i.dueDate)}</td>
                      <td className="px-3 py-1.5 text-right">
                        <Amount value={i.netAmount} />
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <Amount value={i.vatAmount} />
                      </td>
                      <td className="px-3 py-1.5 text-right font-medium">
                        <Amount value={i.totalAmount} />
                      </td>
                      <td className={cn('px-3 py-1.5 text-right', overdue && 'font-medium text-red-700')}>
                        {i.status === 'posted' && <Amount value={i.outstanding} />}
                      </td>
                      <td className="px-3 py-1.5">
                        <span className="flex flex-wrap gap-1">
                          <InvoiceStatusBadge status={i.status} />
                          <PaymentStatusBadge status={i.paymentStatus} invoiceStatus={i.status} />
                          {overdue && <Badge tone="red">Хугацаа хэтэрсэн</Badge>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={4} className="px-3 py-2 text-right text-xs text-slate-600">
                    Хуудасны дүн (зөвхөн батлагдсан)
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={totalNet} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={totalVat} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={totalAll} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={totalOutstanding} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {data && (
          <div className="print:hidden"><Pagination
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            unitFrom="нэхэмжлэхээс"
            onPage={(p) => update({ page: p }, false)}
            onPageSize={(s) => update({ pageSize: s })}
          /></div>
        )}
      </Card>
    </div>
  );
}
