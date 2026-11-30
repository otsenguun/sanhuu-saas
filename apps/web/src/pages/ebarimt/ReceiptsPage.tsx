import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { RefreshCw, Receipt as ReceiptIcon, Send, Undo2 } from 'lucide-react';
import { ReceiptStatus, ReceiptStatusLabel, ReceiptType, ReceiptTypeLabel, type Receipt } from '@sanhuu/shared';
import {
  useCurrentCompany,
  useEbarimtStatus,
  useReceipts,
  useRetryReceipt,
  useReturnReceipt,
  useSendEbarimtData,
} from '@/api/hooks';
import type { ReceiptListQuery } from '@/api/client';
import { Amount, DateRangeFields } from '@/components/ledger';
import { ReceiptStatusBadge } from '@/components/ebarimt';
import { Pagination } from '@/components/Pagination';
import { Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Input, InfoAlert, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, isValidIsoDate } from '@/lib/dates';
import { PAGE_SIZES } from '@/lib/pagination';
import { canWriteInvoicing } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';

function StatusPanel({ canEdit }: { canEdit: boolean }) {
  const q = useEbarimtStatus();
  const send = useSendEbarimtData();
  const toast = useToast();
  const doSend = async () => {
    try {
      const r = await send.mutateAsync();
      if (r.success) toast.success(r.message ?? 'Өгөгдөл илгээгдлээ');
    } catch {
      /* send.error */
    }
  };
  return (
    <Card className="mb-4 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-800">PosAPI төлөв</h2>
          {q.isLoading ? (
            <p className="mt-1 text-sm text-slate-500">Шалгаж байна…</p>
          ) : q.error || !q.data ? (
            <div className="mt-1 space-y-2">
              <InfoAlert tone="amber">
                PosAPI-тай холбогдож чадсангүй: {q.error instanceof Error ? q.error.message : 'Тодорхойгүй алдаа'}
                {' '}
                <Link to="/settings/ebarimt" className="underline">
                  Тохиргоо
                </Link>
              </InfoAlert>
            </div>
          ) : (
            <dl className="mt-1 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-slate-500">Оператор</dt>
                <dd>{q.data.operatorName ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Операторын ТТД</dt>
                <dd className="font-mono">{q.data.operatorTin ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Сүүлд илгээсэн</dt>
                <dd>{q.data.lastSentDate ? formatDateTime(q.data.lastSentDate) : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Үлдсэн сугалаа</dt>
                <dd>{q.data.leftLotteries ?? '—'}</dd>
              </div>
            </dl>
          )}
        </div>
        <div className="flex gap-2">
          <Button size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => void q.refetch()} loading={q.isFetching}>
            Шинэчлэх
          </Button>
          {canEdit && (
            <Button size="sm" variant="primary" icon={<Send className="size-3.5" />} loading={send.isPending} onClick={() => void doSend()}>
              Илгээх
            </Button>
          )}
        </div>
      </div>
      <ErrorAlert className="mt-2" error={send.error} />
    </Card>
  );
}

export function ReceiptsPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const toast = useToast();
  const doReturn = useReturnReceipt();
  const doRetry = useRetryReceipt();
  const [returning, setReturning] = useState<Receipt | null>(null);

  const statusParam = params.get('status');
  const status = ReceiptStatus.safeParse(statusParam).success ? (statusParam as ReceiptStatus) : undefined;
  const typeParam = params.get('type');
  const type = ReceiptType.safeParse(typeParam).success ? (typeParam as ReceiptType) : undefined;
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : '';
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : '';
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const search = useDebouncedValue(searchText.trim(), 300);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 20;

  const query = useMemo<ReceiptListQuery>(
    () => ({ status, type, from: from || undefined, to: to || undefined, search: search || undefined, page, pageSize }),
    [status, type, from, to, search, page, pageSize],
  );
  const { data, isLoading, error, refetch, isFetching } = useReceipts(query);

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
  const filtered = !!(status || type || from || to || search);

  const retry = async (r: Receipt) => {
    doRetry.reset();
    try {
      const res = await doRetry.mutateAsync(r.id);
      if (res.status === 'issued') toast.success('Баримт амжилттай хэвлэгдлээ');
    } catch {
      /* doRetry.error */
    }
  };
  const confirmReturn = async () => {
    if (!returning) return;
    try {
      await doReturn.mutateAsync(returning.id);
      toast.success('Баримт буцаагдлаа');
      setReturning(null);
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <div className="max-w-7xl">
      <PageHeader title="e-barimt баримтууд" subtitle="ТЕГ-д илгээсэн баримтууд, ДДТД, сугалаа" />
      <StatusPanel canEdit={canEdit} />
      <ErrorAlert className="mb-3" error={doRetry.error} />

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={status ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-40">
              <option value="">Бүгд</option>
              {ReceiptStatus.options.map((s) => (
                <option key={s} value={s}>
                  {ReceiptStatusLabel[s]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төрөл</span>
            <Select value={type ?? ''} onChange={(e) => update({ type: e.target.value })} className="w-44">
              <option value="">Бүгд</option>
              {ReceiptType.options.map((s) => (
                <option key={s} value={s}>
                  {ReceiptTypeLabel[s]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <Input
              value={searchText}
              placeholder="ДДТД, нэхэмжлэх, ТТД"
              className="w-52"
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
          <EmptyState title="Баримт олдсонгүй" icon={<ReceiptIcon className="size-8" />}>
            {filtered ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Борлуулалтын нэхэмжлэхийн хуудаснаас e-barimt хэвлэнэ.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-24 px-3 py-2">Огноо</th>
                  <th className="w-36 px-3 py-2">Нэхэмжлэх</th>
                  <th className="w-36 px-3 py-2">Төрөл</th>
                  <th className="px-3 py-2">ДДТД</th>
                  <th className="w-36 px-3 py-2">Сугалаа</th>
                  <th className="w-28 px-3 py-2 text-right">Дүн</th>
                  <th className="w-24 px-3 py-2 text-right">НӨАТ</th>
                  <th className="w-44 px-3 py-2">Төлөв</th>
                  <th className="w-32 px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((r) => (
                  <tr key={r.id} className={cn(r.status === 'returned' && 'text-slate-400')}>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(r.createdAt.slice(0, 10))}</td>
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                      <Link to={`/sales/invoices/${r.sourceId}`} className="hover:text-blue-700 hover:underline">
                        {r.sourceNumber ?? '—'}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 text-xs">
                      {ReceiptTypeLabel[r.type]}
                      {r.customerTin && <div className="font-mono text-slate-500">ТТД {r.customerTin}</div>}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-xs break-all">{r.ddtd ?? '—'}</td>
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">{r.lottery ?? '—'}</td>
                    <td className="px-3 py-1.5 text-right font-medium">
                      <Amount value={r.totalAmount} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.vatAmount} />
                    </td>
                    <td className="px-3 py-1.5">
                      <ReceiptStatusBadge status={r.status} />
                      {r.status === 'failed' && r.error && <div className="mt-1 text-xs text-red-700">{r.error}</div>}
                    </td>
                    <td className="px-3 py-1.5 text-right whitespace-nowrap">
                      {canEdit && r.status === 'issued' && (
                        <Button
                          size="sm"
                          icon={<Undo2 className="size-3.5" />}
                          onClick={() => {
                            doReturn.reset();
                            setReturning(r);
                          }}
                        >
                          Буцаах
                        </Button>
                      )}
                      {canEdit && r.status === 'failed' && (
                        <Button
                          size="sm"
                          icon={<RefreshCw className="size-3.5" />}
                          loading={doRetry.isPending && doRetry.variables === r.id}
                          onClick={() => void retry(r)}
                        >
                          Дахин илгээх
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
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

      <ConfirmDialog
        open={!!returning}
        title="Баримт буцаах"
        confirmLabel="Буцаах"
        tone="danger"
        loading={doReturn.isPending}
        error={doReturn.error}
        onConfirm={() => void confirmReturn()}
        onClose={() => setReturning(null)}
      >
        <b className="font-mono">{returning?.sourceNumber}</b> нэхэмжлэхийн e-barimt баримтыг ТЕГ-д буцаах уу?
      </ConfirmDialog>
    </div>
  );
}
