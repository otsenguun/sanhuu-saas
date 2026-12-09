import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Boxes, Plus } from 'lucide-react';
import {
  InventoryDocumentStatus,
  InventoryDocumentStatusLabel,
  InventoryDocumentType,
  InventoryDocumentTypeLabel,
} from '@sanhuu/shared';
import { useCurrentCompany, useInventoryDocuments, useWarehouses } from '@/api/hooks';
import type { InventoryDocListQuery } from '@/api/client';
import { Amount, DateRangeFields } from '@/components/ledger';
import { InvStatusBadge, InvTypeBadge, OpeningBadge, WarehouseSelect } from '@/components/inventory';
import { Pagination } from '@/components/Pagination';
import { Card, EmptyState, ErrorAlert, Input, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate } from '@/lib/dates';
import { canWriteInvoicing } from '@/lib/permissions';
import { PAGE_SIZES } from '@/lib/pagination';

export function InventoryDocumentsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: warehouses = [] } = useWarehouses(true);

  const typeParam = params.get('type');
  const type = InventoryDocumentType.safeParse(typeParam).success ? (typeParam as InventoryDocumentType) : undefined;
  const statusParam = params.get('status');
  const status = InventoryDocumentStatus.safeParse(statusParam).success ? (statusParam as InventoryDocumentStatus) : undefined;
  const warehouseId = params.get('warehouseId') ?? '';
  const search = params.get('search') ?? '';
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : '';
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 20;

  const query = useMemo<InventoryDocListQuery>(
    () => ({ type, status, warehouseId: warehouseId || undefined, from: from || undefined, to: to || undefined, search: search.trim() || undefined, page, pageSize }),
    [type, status, warehouseId, from, to, search, page, pageSize],
  );
  const { data, isLoading, error, refetch, isFetching } = useInventoryDocuments(query);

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
  const filtered = !!(type || status || warehouseId || from || to || search);

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Бараа материалын баримт"
        subtitle="Орлого, зарлага, шилжүүлэг, тооллого"
        actions={
          canEdit &&
          InventoryDocumentType.options.map((t) => (
            <LinkButton write key={t} to={`/inventory/documents/new?type=${t}`} variant={t === 'receipt' ? 'success' : 'secondary'} icon={<Plus className="size-4" />}>
              {InventoryDocumentTypeLabel[t]}
            </LinkButton>
          ))
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төрөл</span>
            <Select value={type ?? ''} onChange={(e) => update({ type: e.target.value })} className="w-40">
              <option value="">Бүгд</option>
              {InventoryDocumentType.options.map((t) => (
                <option key={t} value={t}>
                  {InventoryDocumentTypeLabel[t]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={status ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-36">
              <option value="">Бүгд</option>
              {InventoryDocumentStatus.options.map((s) => (
                <option key={s} value={s}>
                  {InventoryDocumentStatusLabel[s]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Агуулах</span>
            <WarehouseSelect warehouses={warehouses} value={warehouseId} allowEmpty onChange={(v) => update({ warehouseId: v })} className="w-48" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <Input className="w-48" placeholder="Дугаар, тайлбар" value={search} onChange={(e) => update({ search: e.target.value })} />
          </label>
          <DateRangeFields value={{ from, to }} allowEmpty onChange={(r) => update({ from: r.from, to: r.to })} />
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Баримт олдсонгүй" icon={<Boxes className="size-8" />}>
            {filtered ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний орлогын баримтаа бичнэ үү.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-24 px-3 py-2">Огноо</th>
                  <th className="w-36 px-3 py-2">Дугаар</th>
                  <th className="px-3 py-2">Төрөл</th>
                  <th className="px-3 py-2">Агуулах</th>
                  <th className="px-3 py-2">Тайлбар</th>
                  <th className="w-16 px-3 py-2 text-right">Мөр</th>
                  <th className="w-32 px-3 py-2 text-right">Дүн</th>
                  <th className="w-28 px-3 py-2">Төлөв</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((d) => (
                  <tr key={d.id} onClick={() => navigate(`/inventory/documents/${d.id}`)} className={cn('cursor-pointer hover:bg-blue-50/50', d.status === 'cancelled' && 'text-slate-400')}>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(d.date)}</td>
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">{d.number ?? <span className="font-sans text-slate-400 italic">ноорог</span>}
                      {d.sourceInvoice && <div className="font-sans text-[11px] text-slate-500">Нэхэмжлэх: {d.sourceInvoice.number ?? '—'}</div>}
                    </td>
                    <td className="px-3 py-1.5">
                      <InvTypeBadge type={d.type} />
                      {d.isOpening && <span className="ml-1"><OpeningBadge /></span>}
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">
                      {d.warehouse.name}
                      {d.toWarehouse && ` → ${d.toWarehouse.name}`}
                    </td>
                    <td className="max-w-xs truncate px-3 py-1.5">
                      <Link to={`/inventory/documents/${d.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-blue-700 hover:underline">
                        {d.description || d.partner?.name || '—'}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{d.lineCount}</td>
                    <td className="px-3 py-1.5 text-right">{d.totalAmount !== null && <Amount value={d.totalAmount} />}</td>
                    <td className="px-3 py-1.5">
                      <InvStatusBadge status={d.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <Pagination total={data.total} page={data.page} pageSize={data.pageSize} unitFrom="баримтаас" onPage={(p) => update({ page: p }, false)} onPageSize={(s) => update({ pageSize: s })} />
        )}
      </Card>
    </div>
  );
}
