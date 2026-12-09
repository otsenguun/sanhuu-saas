import { useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { CostingMethod, CostingMethodLabel, InventorySettingsInput, type Account, type InventorySettings } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useInventorySettings, useSaveInventorySettings, useWarehouses } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { WarehouseSelect } from '@/components/inventory';
import { Button, Card, ErrorAlert, Field, InfoAlert, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { canManageInvoicingSettings } from '@/lib/permissions';

type FormState = {
  costingMethod: CostingMethod;
  inventoryAccountId: string;
  cogsAccountId: string;
  shortageAccountId: string;
  surplusAccountId: string;
  defaultWarehouseId: string;
};

const fromSettings = (s: InventorySettings): FormState => ({
  costingMethod: s.costingMethod,
  inventoryAccountId: s.inventoryAccount?.id ?? '',
  cogsAccountId: s.cogsAccount?.id ?? '',
  shortageAccountId: s.shortageAccount?.id ?? '',
  surplusAccountId: s.surplusAccount?.id ?? '',
  defaultWarehouseId: s.defaultWarehouseId ?? '',
});

export function InventorySettingsPage() {
  const settingsQ = useInventorySettings();
  const accountsQ = useAccounts();
  const whQ = useWarehouses(true);
  if (settingsQ.isLoading || accountsQ.isLoading || whQ.isLoading) return <PageLoader />;
  const err = settingsQ.error ?? accountsQ.error ?? whQ.error;
  if (err || !settingsQ.data) return <ErrorAlert error={err ?? 'Тохиргоо олдсонгүй'} onRetry={() => void settingsQ.refetch()} />;
  return <SettingsForm key={JSON.stringify(settingsQ.data)} settings={settingsQ.data} accounts={accountsQ.data ?? []} warehouses={whQ.data ?? []} />;
}

function SettingsForm({ settings, accounts, warehouses }: { settings: InventorySettings; accounts: Account[]; warehouses: React.ComponentProps<typeof WarehouseSelect>['warehouses'] }) {
  const { company } = useCurrentCompany();
  const canEdit = canManageInvoicingSettings(company?.role);
  const save = useSaveInventorySettings();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => fromSettings(settings));
  const [showErrors, setShowErrors] = useState(false);
  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async () => {
    setShowErrors(true);
    const parsed = InventorySettingsInput.safeParse({ ...form, defaultWarehouseId: form.defaultWarehouseId || null });
    if (!parsed.success) return;
    try {
      await save.mutateAsync(parsed.data);
      toast.success('Тохиргоо хадгалагдлаа');
    } catch {
      /* save.error */
    }
  };

  const picker = (id: string, label: string, key: Exclude<keyof FormState, 'costingMethod' | 'defaultWarehouseId'>, hint: string, types: Account['type'][]) => (
    <Field label={label} htmlFor={id} required error={showErrors && !form[key] ? 'Данс сонгоно уу' : undefined} hint={hint}>
      <AccountPicker
        id={id}
        options={postable.filter((a) => types.includes(a.type))}
        allAccounts={accounts}
        value={form[key]}
        disabled={!canEdit}
        invalid={showErrors && !form[key]}
        onChange={(v) => set({ [key]: v })}
        className="h-9"
      />
    </Field>
  );

  return (
    <div className="max-w-3xl">
      <PageHeader title="Бараа материалын тохиргоо" subtitle="Өртөг тооцох арга, журналын дансууд" />
      {!canEdit && (
        <InfoAlert tone="amber" className="mb-3">
          Тохиргоог зөвхөн эзэмшигч, ерөнхий нягтлан бодогч өөрчилнө.
        </InfoAlert>
      )}
      <Card className="p-4">
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field
            label="Өртөг тооцох арга"
            htmlFor="inv-costing"
            className="md:col-span-2"
            hint={
              settings.hasMovements
                ? 'Бараа материалын хөдөлгөөн гарсан тул аргыг өөрчлөх боломжгүй.'
                : 'Анхны хөдөлгөөн гарсны дараа өөрчлөх боломжгүй болно.'
            }
          >
            <Select id="inv-costing" value={form.costingMethod} disabled={!canEdit || settings.hasMovements} onChange={(e) => set({ costingMethod: e.target.value as CostingMethod })}>
              {CostingMethod.options.map((m) => (
                <option key={m} value={m}>
                  {CostingMethodLabel[m]}
                </option>
              ))}
            </Select>
          </Field>
          {picker('inv-set-inv', 'Бараа материалын данс', 'inventoryAccountId', 'Барааны данс заагаагүй үед ашиглана', ['asset'])}
          {picker('inv-set-cogs', 'Борлуулсан барааны өртөг', 'cogsAccountId', 'Зарлагын баримтын анхдагч харьцсан данс', ['expense'])}
          {picker('inv-set-short', 'Тооллогын дутагдал', 'shortageAccountId', 'Дутагдлын зардал (Дт)', ['expense'])}
          {picker('inv-set-surplus', 'Тооллогын илүүдэл', 'surplusAccountId', 'Илүүдлийн орлого (Кт)', ['revenue', 'expense'])}
          <Field label="Үндсэн агуулах" htmlFor="inv-set-wh" hint="Шинэ баримтад автоматаар сонгогдоно">
            <WarehouseSelect id="inv-set-wh" warehouses={warehouses} value={form.defaultWarehouseId} allowEmpty emptyLabel="Сонгоогүй" disabled={!canEdit} onChange={(v) => set({ defaultWarehouseId: v })} />
          </Field>
          <div className="md:col-span-2">
            <ErrorAlert error={save.error} />
          </div>
          {canEdit && (
            <div className="flex justify-end md:col-span-2">
              <Button type="submit" variant="primary" write icon={<Save className="size-4" />} loading={save.isPending}>
                Хадгалах
              </Button>
            </div>
          )}
        </form>
      </Card>
    </div>
  );
}
