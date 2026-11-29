import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowDownLeft, ArrowUpRight, Receipt } from 'lucide-react';
import {
  CashDocStatus,
  CashDocStatusLabel,
  CashDocType,
  CashDocTypeLabel,
  sumMoney,
} from '@sanhuu/shared';
import { useCashBankAccounts, useCashDocuments, useCurrentCompany } from '@/api/hooks';
import type { CashDocumentListQuery } from '@/api/client';
import { Amount, DateRangeFields } from '@/components/ledger';
import { Pagination } from '@/components/Pagination';
import { PAGE_SIZES } from '@/lib/pagination';
import { CashDocStatusBadge, CashDocTypeBadge } from '@/components/treasury';
import { Card, EmptyState, ErrorAlert, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate } from '@/lib/dates';
import { canWriteTreasury } from '@/lib/permissions';

export function CashDocumentsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { company } = useCurrentCompany();
  const canEdit = canWriteTreasury(company?.role);
  const { data: cashAccounts = [] } = useCashBankAccounts();

  const accountId = params.get('accountId') ?? '';
  const typeParam = params.get('type');
  const type = CashDocType.safeParse(typeParam).success ? (typeParam as CashDocType) : undefined;
  const statusParam = params.get('status');
  const status = CashDocStatus.safeParse(statusParam).success ? (statusParam as CashDocStatus) : undefined;
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : '';
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 20;

  const query = useMemo<CashDocumentListQuery>(
    () => ({
      cashBankAccountId: accountId || undefined,
      type,
      status,
      from: from || undefined,
      to: to || undefined,
      page,
      pageSize,
    }),
    [accountId, type, status, from, to, page, pageSize],
  );
  const { data, isLoading, error, refetch, isFetching } = useCashDocuments(query);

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
  // Цуцлагдсан баримтыг дүнд оруулахгүй
  const counted = items.filter((d) => d.status !== 'cancelled');
  const pageReceipt = sumMoney(counted.filter((d) => d.type === 'receipt').map((d) => d.amount));
  const pagePayment = sumMoney(counted.filter((d) => d.type === 'payment').map((d) => d.amount));
  const newLink = (t: CashDocType) => `/treasury/documents/new?${new URLSearchParams({ type: t, ...(accountId ? { accountId } : {}) })}`;
  const filtered = !!(accountId || type || status || from || to);

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Мөнгөн баримт"
        subtitle="Кассын орлого, зарлагын ордер, банкны орлого, зарлага"
        actions={
          canEdit && (
            <>
              <LinkButton to={newLink('receipt')} variant="success" icon={<ArrowDownLeft className="size-4" />}>
                Орлогын баримт
              </LinkButton>
              <LinkButton to={newLink('payment')} variant="primary" icon={<ArrowUpRight className="size-4" />}>
                Зарлагын баримт
              </LinkButton>
            </>
          )
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Касс / харилцах</span>
            <Select value={accountId} onChange={(e) => update({ accountId: e.target.value })} className="w-56">
              <option value="">Бүгд</option>
              {cashAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төрөл</span>
            <Select value={type ?? ''} onChange={(e) => update({ type: e.target.value })} className="w-32">
              <option value="">Бүгд</option>
              {CashDocType.options.map((t) => (
                <option key={t} value={t}>
                  {CashDocTypeLabel[t]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={status ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-36">
              <option value="">Бүгд</option>
              {CashDocStatus.options.map((s) => (
                <option key={s} value={s}>
                  {CashDocStatusLabel[s]}
                </option>
              ))}
            </Select>
          </label>
          <DateRangeFields value={{ from, to }} allowEmpty onChange={(r) => update({ from: r.from, to: r.to })} />
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Мөнгөн баримт олдсонгүй" icon={<Receipt className="size-8" />}>
            {filtered ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний орлого, зарлагын баримтаа бичнэ үү.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-24 px-3 py-2">Огноо</th>
                  <th className="w-36 px-3 py-2">Дугаар</th>
                  <th className="w-24 px-3 py-2">Төрөл</th>
                  <th className="px-3 py-2">Касс / харилцах</th>
                  <th className="px-3 py-2">Гүйлгээний утга</th>
                  <th className="px-3 py-2">Харилцагч</th>
                  <th className="w-32 px-3 py-2 text-right">Орлого</th>
                  <th className="w-32 px-3 py-2 text-right">Зарлага</th>
                  <th className="w-28 px-3 py-2">Төлөв</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => navigate(`/treasury/documents/${d.id}`)}
                    className={cn('cursor-pointer hover:bg-blue-50/50', d.status === 'cancelled' && 'text-slate-400')}
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(d.date)}</td>
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                      {d.number ?? <span className="font-sans text-slate-400 italic">ноорог</span>}
                    </td>
                    <td className="px-3 py-1.5">
                      <CashDocTypeBadge type={d.type} />
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{d.cashBankAccountName}</td>
                    <td className="max-w-xs truncate px-3 py-1.5">
                      <Link
                        to={`/treasury/documents/${d.id}`}
                        onClick={(ev) => ev.stopPropagation()}
                        className="hover:text-blue-700 hover:underline"
                      >
                        {d.description}
                      </Link>
                    </td>
                    <td className="max-w-[12rem] truncate px-3 py-1.5 text-slate-600">{d.partnerName}</td>
                    <td className="px-3 py-1.5 text-right">{d.type === 'receipt' && <Amount value={d.amount} />}</td>
                    <td className="px-3 py-1.5 text-right">{d.type === 'payment' && <Amount value={d.amount} />}</td>
                    <td className="px-3 py-1.5">
                      <CashDocStatusBadge status={d.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={6} className="px-3 py-2 text-right text-xs text-slate-600">
                    Хуудасны дүн (цуцлагдсаныг оруулаагүй)
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={pageReceipt} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={pagePayment} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {data && (
          <Pagination
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            unitFrom="баримтаас"
            onPage={(p) => update({ page: p }, false)}
            onPageSize={(s) => update({ pageSize: s })}
          />
        )}
      </Card>
    </div>
  );
}
