import { ExportButtons, fetchAllPages } from '@/components/ExportButtons';
import { api } from '@/api';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Plus, Search, Users } from 'lucide-react';
import { PartnerType, PartnerTypeLabel, type Partner } from '@sanhuu/shared';
import { useCurrentCompany, usePartners, useSavePartner } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import type { PartnerListQuery } from '@/api/client';
import { Pagination } from '@/components/Pagination';
import { PAGE_SIZES } from '@/lib/pagination';
import { PartnerDialog, type PartnerDialogState } from '@/components/PartnerDialog';
import { Badge, Button, Card, EmptyState, ErrorAlert, Input, PageHeader, PageLoader, Select, Switch } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { NO_TREASURY_WRITE, canWriteTreasury } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export function PartnersPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const canEdit = canWriteTreasury(company?.role);
  const toast = useToast();
  const save = useSavePartner();
  const [dialog, setDialog] = useState<PartnerDialogState>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const q = params.get('q') ?? '';
  const [searchText, setSearchText] = useState(q);
  const debouncedSearch = useDebouncedValue(searchText.trim(), 300);
  const typeParam = params.get('type');
  const type = PartnerType.safeParse(typeParam).success ? (typeParam as PartnerType) : undefined;
  const roleParam = params.get('role');
  const role = roleParam === 'customer' || roleParam === 'supplier' ? roleParam : undefined;
  const activeParam = params.get('active');
  const isActive = activeParam === 'true' || activeParam === 'false' ? activeParam : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 20;

  const update = (patch: Record<string, string | number | undefined>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '') next.delete(k);
      else next.set(k, String(v));
    }
    if (resetPage && !('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  // Хайлтын текстийг URL-д (debounce-той) тусгана
  useEffect(() => {
    if (debouncedSearch === q) return;
    const next = new URLSearchParams(params);
    if (debouncedSearch) next.set('q', debouncedSearch);
    else next.delete('q');
    next.delete('page');
    setParams(next, { replace: true });
  }, [debouncedSearch, q, params, setParams]);

  const query = useMemo<PartnerListQuery>(
    () => ({ search: q || undefined, type, role, isActive, page, pageSize }),
    [q, type, role, isActive, page, pageSize],
  );
  const { data, isLoading, error, refetch, isFetching } = usePartners(query);
  const items = data?.items ?? [];
  const filtered = !!(q || type || role || isActive);

  const setActive = async (p: Partner, active: boolean) => {
    setTogglingId(p.id);
    try {
      await save.mutateAsync({ id: p.id, update: { isActive: active } });
      toast.success(`${p.name} ${active ? 'идэвхжлээ' : 'идэвхгүй боллоо'}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Харилцагч"
        subtitle="Худалдан авагч, нийлүүлэгч байгууллага, хувь хүмүүс"
        actions={
          <>
            <ExportButtons
              disabled={!data || data.items.length === 0}
              getTable={async () => {
                const all = await fetchAllPages((p, ps) => api.listPartners({ ...query, page: p, pageSize: ps }));
                return {
                  title: 'Харилцагч',
                  fileSuffix: [],
                  columns: [
                    { header: 'Код', key: 'code', width: 12 },
                    { header: 'Нэр', key: 'name', width: 40 },
                    { header: 'Төрөл', key: 'type', width: 16 },
                    { header: 'Регистр', key: 'reg', width: 14 },
                    { header: 'Харилцаа', key: 'roles', width: 28 },
                    { header: 'Утас', key: 'phone', width: 16 },
                    { header: 'И-мэйл', key: 'email', width: 28 },
                    { header: 'Хаяг', key: 'addr', width: 40 },
                    { header: 'Идэвхтэй', key: 'active', width: 10 },
                  ],
                  rows: all.map((p) => ({
                    values: {
                      code: p.code,
                      name: p.name,
                      type: PartnerTypeLabel[p.type],
                      reg: p.registrationNumber,
                      roles: [p.isCustomer && 'Худалдан авагч', p.isSupplier && 'Нийлүүлэгч', p.isVatPayer && 'НӨАТ'].filter(Boolean).join(', '),
                      phone: p.phone,
                      email: p.email,
                      addr: p.address,
                      active: p.isActive ? 'Тийм' : 'Үгүй',
                    },
                  })),
                };
              }}
            />
            <Button
              variant="primary"
              icon={<Plus className="size-4" />}
              disabled={!canEdit}
              title={canEdit ? undefined : NO_TREASURY_WRITE}
              onClick={() => setDialog({ mode: 'create' })}
            >
              Шинэ харилцагч
            </Button>
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-slate-400" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Нэр, код, регистр…"
                className="w-72 pl-8"
              />
            </div>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төрөл</span>
            <Select value={type ?? ''} onChange={(e) => update({ type: e.target.value })} className="w-40">
              <option value="">Бүгд</option>
              {PartnerType.options.map((t) => (
                <option key={t} value={t}>
                  {PartnerTypeLabel[t]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Харилцаа</span>
            <Select value={role ?? ''} onChange={(e) => update({ role: e.target.value })} className="w-44">
              <option value="">Бүгд</option>
              <option value="customer">Худалдан авагч</option>
              <option value="supplier">Нийлүүлэгч</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={isActive ?? ''} onChange={(e) => update({ active: e.target.value })} className="w-36">
              <option value="">Бүгд</option>
              <option value="true">Идэвхтэй</option>
              <option value="false">Идэвхгүй</option>
            </Select>
          </label>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Харилцагч олдсонгүй" icon={<Users className="size-8" />}>
            {filtered ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний харилцагчаа бүртгэнэ үү.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-24 px-3 py-2">Код</th>
                  <th className="px-3 py-2">Нэр</th>
                  <th className="w-28 px-3 py-2">Төрөл</th>
                  <th className="w-28 px-3 py-2">Регистр</th>
                  <th className="w-56 px-3 py-2">Харилцаа</th>
                  <th className="w-32 px-3 py-2">Утас</th>
                  <th className="w-20 px-3 py-2 text-center">Идэвхтэй</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => canEdit && setDialog({ mode: 'edit', partner: p })}
                    className={cn(canEdit && 'cursor-pointer hover:bg-blue-50/50', !p.isActive && 'text-slate-400')}
                  >
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">{p.code}</td>
                    <td className="px-3 py-1.5">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      {(p.email || p.address) && (
                        <div className="truncate text-xs text-slate-500">{[p.email, p.address].filter(Boolean).join(' · ')}</div>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">{PartnerTypeLabel[p.type]}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{p.registrationNumber}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex flex-wrap gap-1">
                        {p.isCustomer && <Badge tone="green">Худалдан авагч</Badge>}
                        {p.isSupplier && <Badge tone="blue">Нийлүүлэгч</Badge>}
                        {p.isVatPayer && <Badge tone="gray">НӨАТ</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{p.phone}</td>
                    <td className="px-3 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                      <Switch
                        checked={p.isActive}
                        disabled={!canEdit || togglingId === p.id}
                        onChange={(v) => void setActive(p, v)}
                        label={p.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && (
          <div className="print:hidden"><Pagination
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            unitFrom="харилцагчаас"
            onPage={(p) => update({ page: p }, false)}
            onPageSize={(s) => update({ pageSize: s })}
          /></div>
        )}
      </Card>

      <PartnerDialog state={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
