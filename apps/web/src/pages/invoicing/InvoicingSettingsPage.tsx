import { useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { InvoicingSettingsInput, type Account, type InvoicingSettings } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useInvoicingSettings, useSaveInvoicingSettings } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Button, Card, ErrorAlert, Field, InfoAlert, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { canManageInvoicingSettings } from '@/lib/permissions';

type FormState = {
  arAccountId: string;
  apAccountId: string;
  outputVatAccountId: string;
  inputVatAccountId: string;
  defaultRevenueAccountId: string;
  defaultExpenseAccountId: string;
};

const fromSettings = (s: InvoicingSettings): FormState => ({
  arAccountId: s.arAccount?.id ?? '',
  apAccountId: s.apAccount?.id ?? '',
  outputVatAccountId: s.outputVatAccount?.id ?? '',
  inputVatAccountId: s.inputVatAccount?.id ?? '',
  defaultRevenueAccountId: s.defaultRevenueAccount?.id ?? '',
  defaultExpenseAccountId: s.defaultExpenseAccount?.id ?? '',
});

export function InvoicingSettingsPage() {
  const settingsQ = useInvoicingSettings();
  const accountsQ = useAccounts();
  if (settingsQ.isLoading || accountsQ.isLoading) return <PageLoader />;
  const err = settingsQ.error ?? accountsQ.error;
  if (err || !settingsQ.data) return <ErrorAlert error={err ?? 'Тохиргоо олдсонгүй'} onRetry={() => void settingsQ.refetch()} />;
  return <SettingsForm key={JSON.stringify(settingsQ.data)} settings={settingsQ.data} accounts={accountsQ.data ?? []} />;
}

function SettingsForm({ settings, accounts }: { settings: InvoicingSettings; accounts: Account[] }) {
  const { company } = useCurrentCompany();
  const canEdit = canManageInvoicingSettings(company?.role);
  const save = useSaveInvoicingSettings();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => fromSettings(settings));
  const [showErrors, setShowErrors] = useState(false);

  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const byType = (...types: Account['type'][]) => postable.filter((a) => types.includes(a.type));

  const required = (v: string) => (showErrors && !v ? 'Данс сонгоно уу' : undefined);
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async () => {
    setShowErrors(true);
    const parsed = InvoicingSettingsInput.safeParse({
      ...form,
      defaultRevenueAccountId: form.defaultRevenueAccountId || null,
      defaultExpenseAccountId: form.defaultExpenseAccountId || null,
    });
    if (!parsed.success) return;
    try {
      await save.mutateAsync(parsed.data);
      toast.success('Тохиргоо хадгалагдлаа');
    } catch {
      /* save.error */
    }
  };

  const picker = (
    id: string,
    label: string,
    key: keyof FormState,
    options: Account[],
    hint: string,
    isRequired: boolean,
  ) => (
    <Field label={label} htmlFor={id} required={isRequired} error={isRequired ? required(form[key]) : undefined} hint={hint}>
      <AccountPicker
        id={id}
        options={options}
        allAccounts={accounts}
        value={form[key]}
        disabled={!canEdit}
        invalid={isRequired && showErrors && !form[key]}
        onChange={(v) => set({ [key]: v })}
        className="h-9"
      />
    </Field>
  );

  return (
    <div className="max-w-3xl">
      <PageHeader title="Борлуулалтын тохиргоо" subtitle="Нэхэмжлэх батлахад журналын бичилтэд ашиглах дансууд" />
      {!canEdit && <InfoAlert tone="amber" className="mb-3">Тохиргоог зөвхөн эзэмшигч, ерөнхий нягтлан бодогч өөрчилнө.</InfoAlert>}
      {!settings.companyIsVatPayer && (
        <InfoAlert className="mb-3">Компани НӨАТ төлөгч биш тул нэхэмжлэхийн мөр зөвхөн «НӨАТ-гүй» байна.</InfoAlert>
      )}
      <Card className="p-4">
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {picker('set-ar', 'Авлагын данс', 'arAccountId', byType('asset'), 'Борлуулалтын нэхэмжлэхийн нийт дүн (Дт)', true)}
          {picker('set-ap', 'Өглөгийн данс', 'apAccountId', byType('liability'), 'Худалдан авалтын нэхэмжлэхийн нийт дүн (Кт)', true)}
          {picker('set-out-vat', 'НӨАТ-ын өглөг', 'outputVatAccountId', byType('liability'), 'Борлуулалтын НӨАТ (Кт)', true)}
          {picker('set-in-vat', 'НӨАТ-ын авлага', 'inputVatAccountId', byType('asset'), 'Худалдан авалтын хасагдах НӨАТ (Дт)', true)}
          {picker('set-rev', 'Анхдагч орлогын данс', 'defaultRevenueAccountId', byType('revenue'), 'Борлуулалтын шинэ мөрөнд автоматаар сонгогдоно', false)}
          {picker(
            'set-exp',
            'Анхдагч зардал / хөрөнгийн данс',
            'defaultExpenseAccountId',
            byType('expense', 'asset'),
            'Худалдан авалтын шинэ мөрөнд автоматаар сонгогдоно',
            false,
          )}
          <div className="md:col-span-2">
            <ErrorAlert error={save.error} />
          </div>
          {canEdit && (
            <div className="flex justify-end md:col-span-2">
              <Button type="submit" variant="primary" icon={<Save className="size-4" />} loading={save.isPending}>
                Хадгалах
              </Button>
            </div>
          )}
        </form>
      </Card>
    </div>
  );
}
