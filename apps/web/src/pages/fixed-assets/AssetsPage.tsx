import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Landmark, Plus } from 'lucide-react';
import { AssetStatus, AssetStatusLabel } from '@sanhuu/shared';
import { useAssetCategories, useAssets, useCurrentCompany } from '@/api/hooks';
import type { FixedAssetListQuery } from '@/api/client';
import { Amount } from '@/components/ledger';
import { AssetStatusBadge, CategorySelect, FaHead } from '@/components/fixed-assets';
import { Pagination } from '@/components/Pagination';
import { Card, EmptyState, ErrorAlert, Input, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/dates';
import { canWriteInvoicing } from '@/lib/permissions';
import { PAGE_SIZES } from '@/lib/pagination';

export function AssetsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: categories = [] } = useAssetCategories(true);

  const statusParam = params.get('status');
  const status = AssetStatus.safeParse(statusParam).success ? (statusParam as AssetStatus) : undefined;
  const categoryId = params.get('categoryId') ?? '';
  const search = params.get('search') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 20;

  const query = useMemo<FixedAssetListQuery>(
    () => ({ status, categoryId: categoryId || undefined, search: search.trim() || undefined, page, pageSize }),
    [status, categoryId, search, page, pageSize],
  );
  const { data, isLoading, error, refetch, isFetching } = useAssets(query);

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
  const filtered = !!(status || categoryId || search);

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Үндсэн хөрөнгө"
        subtitle="Хөрөнгийн бүртгэл, цэвэр дүн"
        actions={
          canEdit && (
            <LinkButton to="/fixed-assets/assets/new" variant="primary" write icon={<Plus className="size-4" />}>
              Шинэ хөрөнгө
            </LinkButton>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <Input className="w-56" placeholder="Дугаар, нэр, байршил" value={search} onChange={(e) => update({ search: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Ангилал</span>
            <CategorySelect categories={categories} value={categoryId} allowEmpty onChange={(v) => update({ categoryId: v })} className="w-56" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={status ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-44">
              <option value="">Бүгд</option>
              {AssetStatus.options.map((s) => (
                <option key={s} value={s}>
                  {AssetStatusLabel[s]}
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
          <EmptyState title="Хөрөнгө олдсонгүй" icon={<Landmark className="size-8" />}>
            {filtered ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний хөрөнгөө бүртгэнэ үү.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <FaHead>
                <th className="w-28 px-3 py-2">Дугаар</th>
                <th className="px-3 py-2">Нэр</th>
                <th className="px-3 py-2">Ангилал</th>
                <th className="w-36 px-3 py-2">Төлөв</th>
                <th className="w-28 px-3 py-2">Ашиглалтад орсон</th>
                <th className="w-32 px-3 py-2 text-right">Анхны өртөг</th>
                <th className="w-32 px-3 py-2 text-right">Хуримтлагдсан</th>
                <th className="w-32 px-3 py-2 text-right">Цэвэр дүн</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {items.map((a) => (
                  <tr key={a.id} onClick={() => navigate(`/fixed-assets/assets/${a.id}`)} className={cn('cursor-pointer hover:bg-blue-50/50', a.status === 'disposed' && 'text-slate-400')}>
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">{a.code}</td>
                    <td className="px-3 py-1.5">
                      <Link to={`/fixed-assets/assets/${a.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-blue-700 hover:underline">
                        {a.name}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">{a.category.name}</td>
                    <td className="px-3 py-1.5">
                      <AssetStatusBadge status={a.status} />
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(a.inServiceDate)}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={a.cost} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={a.accumulatedDepreciation} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={a.netBookValue} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <Pagination total={data.total} page={data.page} pageSize={data.pageSize} unitFrom="хөрөнгөөс" onPage={(p) => update({ page: p }, false)} onPageSize={(s) => update({ pageSize: s })} />
        )}
      </Card>
    </div>
  );
}
