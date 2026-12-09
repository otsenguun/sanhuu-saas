import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Package, Plus, Search } from 'lucide-react';
import { ItemInput, ItemType, ItemTypeLabel, formatMoney, type Item } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useItems, useSaveItem } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Qty } from '@/components/inventory';
import { Pagination } from '@/components/Pagination';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { cn } from '@/lib/cn';
import { canWriteInvoicing } from '@/lib/permissions';
import { PAGE_SIZES } from '@/lib/pagination';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export const UNIT_SUGGESTIONS = ['ш', 'кг', 'л', 'м', 'хайрцаг'];

type Form = {
  code: string;
  name: string;
  type: ItemType;
  unit: string;
  barcode: string;
  inventoryAccountId: string;
  salesPrice: string;
  isActive: boolean;
};

const toForm = (i: Item | null): Form => ({
  code: i?.code ?? '',
  name: i?.name ?? '',
  type: i?.type ?? 'goods',
  unit: i?.unit ?? 'ш',
  barcode: i?.barcode ?? '',
  inventoryAccountId: i?.inventoryAccount?.id ?? '',
  salesPrice: i?.salesPrice ?? '',
  isActive: i?.isActive ?? true,
});

function ItemDialog({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const save = useSaveItem();
  const toast = useToast();
  const accountsQ = useAccounts();
  const [form, setForm] = useState<Form>(() => toForm(item));
  const [clientError, setClientError] = useState<string | null>(null);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const accounts = accountsQ.data ?? [];
  const options = useMemo(() => accounts.filter((a) => isPostableAccount(a) && a.type === 'asset'), [accounts]);
  const unitLocked = !!item?.hasMovements;

  const submit = async () => {
    setClientError(null);
    const parsed = ItemInput.safeParse({
      ...form,
      barcode: form.barcode.trim() || null,
      inventoryAccountId: form.inventoryAccountId || null,
      salesPrice: form.salesPrice.trim() ? Number(form.salesPrice).toFixed(2) : null,
    });
    if (!parsed.success) {
      setClientError([...new Set(parsed.error.issues.map((i) => i.message))].join('\n'));
      return;
    }
    try {
      await save.mutateAsync({ id: item?.id, input: parsed.data });
      toast.success(item ? 'Бараа шинэчлэгдлээ' : 'Бараа нэмэгдлээ');
      onClose();
    } catch {
      /* save.error */
    }
  };

  return (
    <Modal
      open
      onClose={save.isPending ? () => {} : onClose}
      title={item ? 'Бараа засах' : 'Шинэ бараа'}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Болих
          </Button>
          <Button variant="primary" write loading={save.isPending} onClick={() => void submit()}>
            Хадгалах
          </Button>
        </>
      }
    >
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Код" htmlFor="item-code" required>
          <Input id="item-code" value={form.code} maxLength={40} data-autofocus onChange={(e) => set({ code: e.target.value })} />
        </Field>
        <Field label="Төрөл" htmlFor="item-type">
          <Select id="item-type" value={form.type} onChange={(e) => set({ type: e.target.value as ItemType })}>
            {ItemType.options.map((t) => (
              <option key={t} value={t}>
                {ItemTypeLabel[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Нэр" htmlFor="item-name" required className="sm:col-span-2">
          <Input id="item-name" value={form.name} maxLength={300} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Хэмжих нэгж" htmlFor="item-unit" required hint={unitLocked ? 'Хөдөлгөөнтэй барааны нэгжийг өөрчлөх боломжгүй' : undefined}>
          <Input id="item-unit" list="unit-suggestions" value={form.unit} maxLength={20} disabled={unitLocked} onChange={(e) => set({ unit: e.target.value })} />
          <datalist id="unit-suggestions">
            {UNIT_SUGGESTIONS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </Field>
        <Field label="Баркод" htmlFor="item-barcode">
          <Input id="item-barcode" value={form.barcode} maxLength={64} onChange={(e) => set({ barcode: e.target.value })} />
        </Field>
        <Field label="Бараа материалын данс" htmlFor="item-account" hint="Хоосон бол тохиргооны анхдагч данс" className="sm:col-span-2">
          <AccountPicker
            id="item-account"
            options={options}
            allAccounts={accounts}
            value={form.inventoryAccountId}
            onChange={(v) => set({ inventoryAccountId: v })}
            className="h-9"
          />
        </Field>
        <Field label="Борлуулах үнэ (НӨАТ-гүй)" htmlFor="item-price">
          <Input
            id="item-price"
            inputMode="decimal"
            className="text-right tabular-nums"
            value={form.salesPrice}
            onChange={(e) => /^\d{0,15}(\.\d{0,2})?$/.test(e.target.value) && set({ salesPrice: e.target.value })}
          />
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox label="Идэвхтэй" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
        </div>
        {clientError && (
          <p className="text-sm whitespace-pre-line text-red-600 sm:col-span-2" role="alert">
            {clientError}
          </p>
        )}
        <div className="sm:col-span-2">
          <ErrorAlert error={save.error} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function ItemsPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const [search, setSearch] = useState('');
  const [type, setType] = useState<ItemType | ''>('');
  const [active, setActive] = useState<'' | 'true' | 'false'>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[1]);
  const [dialog, setDialog] = useState<{ item: Item | null } | null>(null);
  const debounced = useDebouncedValue(search.trim(), 250);
  const { data, isLoading, error, refetch, isFetching } = useItems({
    search: debounced || undefined,
    type: type || undefined,
    isActive: active || undefined,
    page,
    pageSize,
  });
  const items = data?.items ?? [];

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Бараа"
        subtitle="Бараа материалын бүртгэл"
        actions={
          canEdit && (
            <Button variant="primary" write icon={<Plus className="size-4" />} onClick={() => setDialog({ item: null })}>
              Шинэ бараа
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <div className="relative">
              <Search className="absolute top-2.5 left-2.5 size-4 text-slate-400" />
              <Input
                className="w-64 pl-8"
                placeholder="Код, нэр, баркод"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төрөл</span>
            <Select
              value={type}
              className="w-48"
              onChange={(e) => {
                setType(e.target.value as ItemType | '');
                setPage(1);
              }}
            >
              <option value="">Бүгд</option>
              {ItemType.options.map((t) => (
                <option key={t} value={t}>
                  {ItemTypeLabel[t]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select
              value={active}
              className="w-32"
              onChange={(e) => {
                setActive(e.target.value as '' | 'true' | 'false');
                setPage(1);
              }}
            >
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
          <EmptyState title="Бараа олдсонгүй" icon={<Package className="size-8" />}>
            {debounced || type || active ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний барааг бүртгэнэ үү.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-28 px-3 py-2">Код</th>
                  <th className="px-3 py-2">Нэр</th>
                  <th className="px-3 py-2">Төрөл</th>
                  <th className="w-20 px-3 py-2">Нэгж</th>
                  <th className="w-32 px-3 py-2 text-right">Үлдэгдэл</th>
                  <th className="w-32 px-3 py-2 text-right">Борлуулах үнэ</th>
                  <th className="w-24 px-3 py-2">Төлөв</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => (
                  <tr key={i.id} onClick={() => canEdit && setDialog({ item: i })} className={cn(canEdit && 'cursor-pointer hover:bg-blue-50/50', !i.isActive && 'text-slate-400')}>
                    <td className="px-3 py-1.5 font-mono text-xs">{i.code}</td>
                    <td className="px-3 py-1.5">
                      <Link to={`/inventory/reports/item-card?itemId=${i.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-blue-700 hover:underline">
                        {i.name}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">{ItemTypeLabel[i.type]}</td>
                    <td className="px-3 py-1.5">{i.unit}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Qty value={i.quantityOnHand} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{i.salesPrice ? formatMoney(i.salesPrice) : ''}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={i.isActive ? 'green' : 'gray'}>{i.isActive ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination total={data.total} page={data.page} pageSize={data.pageSize} unitFrom="барааас" onPage={setPage} onPageSize={(s) => { setPageSize(s); setPage(1); }} />}
      </Card>
      {dialog && <ItemDialog item={dialog.item} onClose={() => setDialog(null)} />}
    </div>
  );
}
