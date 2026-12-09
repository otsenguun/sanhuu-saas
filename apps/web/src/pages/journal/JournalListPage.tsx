import { ExportButtons, fetchAllPages } from '@/components/ExportButtons';
import { api } from '@/api';
import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, FileText, Plus } from 'lucide-react';
import { EntryStatus, EntryStatusLabel, sumMoney } from '@sanhuu/shared';
import { useJournalEntries } from '@/api/hooks';
import { Amount, DateRangeFields, SourceBadge, StatusBadge } from '@/components/ledger';
import { isSystemSource } from '@/lib/entry-source';
import { Button, Card, EmptyState, ErrorAlert, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { formatDate, isValidIsoDate } from '@/lib/dates';
import { cn } from '@/lib/cn';

const PAGE_SIZES = [20, 50, 100];

export function JournalListPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : '';
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : '';
  const statusParam = params.get('status');
  const status = EntryStatus.safeParse(statusParam).success ? (statusParam as EntryStatus) : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 20;

  const query = useMemo(() => ({ from: from || undefined, to: to || undefined, status, page, pageSize }), [from, to, status, page, pageSize]);
  const { data, isLoading, error, refetch, isFetching } = useJournalEntries(query);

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
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const pageDebit = sumMoney(items.map((e) => e.totalDebit));
  const pageCredit = sumMoney(items.map((e) => e.totalCredit));
  const firstIndex = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const lastIndex = data ? Math.min(data.page * data.pageSize, data.total) : 0;

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Журналын бичилт"
        subtitle="Ерөнхий журналын гар бичилтүүд"
        actions={
          <>
            <ExportButtons
              disabled={items.length === 0}
              getTable={async () => {
                const all = await fetchAllPages((p, ps) => api.listJournalEntries({ ...query, page: p, pageSize: ps }));
                return {
                  title: 'Журналын бичилт',
                  period: from || to ? `${from ? formatDate(from) : ''} – ${to ? formatDate(to) : ''}` : undefined,
                  fileSuffix: [from, to],
                  columns: [
                    { header: 'Огноо', key: 'date', type: 'date' as const },
                    { header: 'Дугаар', key: 'num', width: 16 },
                    { header: 'Гүйлгээний утга', key: 'desc', width: 50 },
                    { header: 'Баримт', key: 'ref', width: 18 },
                    { header: 'Дебит', key: 'debit', type: 'money' as const },
                    { header: 'Кредит', key: 'credit', type: 'money' as const },
                    { header: 'Төлөв', key: 'status', width: 14 },
                  ],
                  rows: all.map((e) => ({
                    values: { date: e.date, num: e.number ?? 'ноорог', desc: e.description, ref: e.reference, debit: e.totalDebit, credit: e.totalCredit, status: EntryStatusLabel[e.status] },
                  })),
                  totals: [{ desc: `Нийт (${all.length} бичилт)`, debit: sumMoney(all.map((e) => e.totalDebit)), credit: sumMoney(all.map((e) => e.totalCredit)) }],
                };
              }}
            />
            <LinkButton to="/journal/new" variant="primary" icon={<Plus className="size-4" />}>
              Шинэ бичилт
            </LinkButton>
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <DateRangeFields value={{ from, to }} allowEmpty onChange={(r) => update({ from: r.from, to: r.to })} />
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={status ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-40">
              <option value="">Бүгд</option>
              {EntryStatus.options.map((s) => (
                <option key={s} value={s}>
                  {EntryStatusLabel[s]}
                </option>
              ))}
            </Select>
          </label>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Бичилт олдсонгүй" icon={<FileText className="size-8" />}>
            {from || to || status ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний журналын бичилтээ оруулна уу.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-28 px-3 py-2">Огноо</th>
                  <th className="w-36 px-3 py-2">Дугаар</th>
                  <th className="px-3 py-2">Гүйлгээний утга</th>
                  <th className="w-32 px-3 py-2">Баримт</th>
                  <th className="w-36 px-3 py-2 text-right">Дебит</th>
                  <th className="w-36 px-3 py-2 text-right">Кредит</th>
                  <th className="w-28 px-3 py-2">Төлөв</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((e) => (
                  <tr
                    key={e.id}
                    onClick={() => navigate(`/journal/${e.id}`)}
                    className={cn('cursor-pointer hover:bg-blue-50/50', e.status === 'reversed' && 'text-slate-500')}
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(e.date)}</td>
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                      {e.number ?? <span className="font-sans text-slate-400 italic">ноорог</span>}
                    </td>
                    <td className="max-w-md truncate px-3 py-1.5">
                      <Link to={`/journal/${e.id}`} onClick={(ev) => ev.stopPropagation()} className="hover:text-blue-700 hover:underline">
                        {e.description}
                      </Link>
                      {isSystemSource(e.source) && (
                        <span className="ml-2">
                          <SourceBadge source={e.source} />
                        </span>
                      )}
                    </td>
                    <td className="truncate px-3 py-1.5 text-slate-600">{e.reference}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={e.totalDebit} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={e.totalCredit} />
                    </td>
                    <td className="px-3 py-1.5">
                      <StatusBadge status={e.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={4} className="px-3 py-2 text-right text-xs text-slate-600">
                    Хуудасны дүн ({items.length} бичилт)
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={pageDebit} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={pageCredit} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-3 py-2 text-sm text-slate-600 print:hidden">
            <div>
              Нийт <b>{data.total}</b> бичилтээс {firstIndex}–{lastIndex}
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs">
                Хуудсанд
                <Select
                  value={pageSize}
                  onChange={(e) => update({ pageSize: Number(e.target.value) })}
                  className="h-7 w-20 text-xs"
                >
                  {PAGE_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </label>
              <Button
                size="sm"
                icon={<ChevronLeft className="size-3.5" />}
                disabled={page <= 1}
                onClick={() => update({ page: page - 1 }, false)}
                aria-label="Өмнөх хуудас"
              />
              <span className="text-xs tabular-nums">
                {page} / {totalPages}
              </span>
              <Button
                size="sm"
                icon={<ChevronRight className="size-3.5" />}
                disabled={page >= totalPages}
                onClick={() => update({ page: page + 1 }, false)}
                aria-label="Дараах хуудас"
              />
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
