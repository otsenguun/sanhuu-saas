import { useState } from 'react';
import { Plus, Warehouse as WarehouseIcon } from 'lucide-react';
import { WarehouseInput, type Warehouse } from '@sanhuu/shared';
import { useCurrentCompany, useSaveWarehouse, useWarehouses } from '@/api/hooks';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { canWriteInvoicing } from '@/lib/permissions';

function WarehouseDialog({ warehouse, onClose }: { warehouse: Warehouse | null; onClose: () => void }) {
  const save = useSaveWarehouse();
  const toast = useToast();
  const [code, setCode] = useState(warehouse?.code ?? '');
  const [name, setName] = useState(warehouse?.name ?? '');
  const [isActive, setIsActive] = useState(warehouse?.isActive ?? true);
  const [clientError, setClientError] = useState<string | null>(null);

  const submit = async () => {
    const parsed = WarehouseInput.safeParse({ code, name, isActive });
    if (!parsed.success) {
      setClientError('Код, нэрийг бөглөнө үү');
      return;
    }
    setClientError(null);
    try {
      await save.mutateAsync({ id: warehouse?.id, input: parsed.data });
      toast.success(warehouse ? 'Агуулах шинэчлэгдлээ' : 'Агуулах нэмэгдлээ');
      onClose();
    } catch {
      /* save.error */
    }
  };

  return (
    <Modal
      open
      onClose={save.isPending ? () => {} : onClose}
      title={warehouse ? 'Агуулах засах' : 'Шинэ агуулах'}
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
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Код" htmlFor="wh-code" required>
          <Input id="wh-code" value={code} maxLength={20} data-autofocus onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label="Нэр" htmlFor="wh-name" required error={clientError ?? undefined}>
          <Input id="wh-name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Checkbox label="Идэвхтэй" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
        <ErrorAlert error={save.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function WarehousesPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const [includeInactive, setIncludeInactive] = useState(false);
  const { data, isLoading, error, refetch } = useWarehouses(includeInactive);
  const [dialog, setDialog] = useState<{ warehouse: Warehouse | null } | null>(null);
  const rows = data ?? [];

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Агуулах"
        subtitle="Агуулах устгахгүй — идэвхгүй болгоно"
        actions={
          canEdit && (
            <Button variant="primary" write icon={<Plus className="size-4" />} onClick={() => setDialog({ warehouse: null })}>
              Шинэ агуулах
            </Button>
          )
        }
      />
      <Card>
        <div className="border-b border-slate-200 p-3">
          <Checkbox label="Идэвхгүйг харуулах" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
        </div>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Агуулах олдсонгүй" icon={<WarehouseIcon className="size-8" />} />
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="w-28 px-3 py-2">Код</th>
                <th className="px-3 py-2">Нэр</th>
                <th className="w-28 px-3 py-2">Төлөв</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((w) => (
                <tr key={w.id} onClick={() => canEdit && setDialog({ warehouse: w })} className={canEdit ? 'cursor-pointer hover:bg-blue-50/50' : ''}>
                  <td className="px-3 py-1.5 font-mono text-xs">{w.code}</td>
                  <td className="px-3 py-1.5">{w.name}</td>
                  <td className="px-3 py-1.5">
                    <Badge tone={w.isActive ? 'green' : 'gray'}>{w.isActive ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {dialog && <WarehouseDialog warehouse={dialog.warehouse} onClose={() => setDialog(null)} />}
    </div>
  );
}
