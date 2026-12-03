import { useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { PayrollSettingsInput, type Account, type PayrollSettings } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, usePayrollParameters, usePayrollSettings, useSavePayrollSettings } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { ParametersSummary, UnverifiedBanner } from '@/components/payroll';
import { useToast } from '@/components/toast-context';
import { Button, Card, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { isPostableAccount } from '@/lib/account-tree';
import { canManageInvoicingSettings } from '@/lib/permissions';

type Key = 'salaryExpenseAccountId' | 'employerNdshExpenseAccountId' | 'salaryPayableAccountId' | 'ndshPayableAccountId' | 'pitPayableAccountId' | 'deductionAccountId';

const FIELDS: { key: Key; label: string; types: Account['type'][] }[] = [
  { key: 'salaryExpenseAccountId', label: 'Цалингийн зардал (Дт)', types: ['expense'] },
  { key: 'employerNdshExpenseAccountId', label: 'Ажил олгогчийн НДШ-ийн зардал (Дт)', types: ['expense'] },
  { key: 'salaryPayableAccountId', label: 'Цалингийн өглөг — гарт олгох (Кт)', types: ['liability'] },
  { key: 'ndshPayableAccountId', label: 'НДШ-ийн өглөг (Кт)', types: ['liability'] },
  { key: 'pitPayableAccountId', label: 'ХХОАТ-ын өглөг (Кт)', types: ['liability'] },
  { key: 'deductionAccountId', label: 'Урьдчилгаа, бусад суутгал (Кт)', types: ['asset', 'liability'] },
];

const settingsKeyOf: Record<Key, keyof PayrollSettings> = {
  salaryExpenseAccountId: 'salaryExpenseAccount',
  employerNdshExpenseAccountId: 'employerNdshExpenseAccount',
  salaryPayableAccountId: 'salaryPayableAccount',
  ndshPayableAccountId: 'ndshPayableAccount',
  pitPayableAccountId: 'pitPayableAccount',
  deductionAccountId: 'deductionAccount',
};

function SettingsForm({ settings, accounts, canEdit }: { settings: PayrollSettings; accounts: Account[]; canEdit: boolean }) {
  const save = useSavePayrollSettings();
  const toast = useToast();
  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const [ids, setIds] = useState<Record<Key, string>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, (settings[settingsKeyOf[f.key]] as { id: string } | null)?.id ?? ''])) as Record<Key, string>,
  );
  const [rate, setRate] = useState(settings.employerNdshRate ?? '');
  const [showErrors, setShowErrors] = useState(false);

  const parsed = PayrollSettingsInput.safeParse({ ...ids, employerNdshRate: rate.trim() === '' ? null : rate.trim() });
  const rateError = showErrors && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === 'employerNdshRate')?.message : undefined;

  const submit = async () => {
    setShowErrors(true);
    if (!parsed.success) return;
    try {
      await save.mutateAsync(parsed.data);
      toast.success('Тохиргоо хадгалагдлаа');
    } catch {
      /* save.error */
    }
  };

  return (
    <Card className="mb-4 p-4">
      <h2 className="mb-3 text-sm font-semibold text-slate-800">Журналын дансууд</h2>
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {FIELDS.map((f) => (
          <Field key={f.key} label={f.label} htmlFor={`pr-${f.key}`} required error={showErrors && !ids[f.key] ? 'Данс сонгоно уу' : undefined}>
            <AccountPicker
              id={`pr-${f.key}`}
              options={postable.filter((a) => f.types.includes(a.type))}
              allAccounts={accounts}
              value={ids[f.key]}
              disabled={!canEdit}
              invalid={showErrors && !ids[f.key]}
              onChange={(v) => setIds((x) => ({ ...x, [f.key]: v }))}
              className="h-9"
            />
          </Field>
        ))}
        <Field label="Ажил олгогчийн НДШ-ийн хувь (%)" htmlFor="pr-rate" error={rateError} hint="Хоосон бол хуулийн анхдагч хувийг хэрэглэнэ">
          <Input id="pr-rate" inputMode="decimal" className="w-32" value={rate} disabled={!canEdit} invalid={!!rateError} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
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
  );
}

export function PayrollSettingsPage() {
  const { company } = useCurrentCompany();
  const canEdit = canManageInvoicingSettings(company?.role);
  const settingsQ = usePayrollSettings();
  const paramsQ = usePayrollParameters();
  const accountsQ = useAccounts();

  if (settingsQ.isLoading || paramsQ.isLoading || accountsQ.isLoading) return <PageLoader />;
  const err = settingsQ.error ?? paramsQ.error ?? accountsQ.error;
  if (err || !settingsQ.data || !paramsQ.data) return <ErrorAlert error={err ?? 'Тохиргоо олдсонгүй'} onRetry={() => void settingsQ.refetch()} />;

  return (
    <div className="max-w-5xl">
      <PageHeader title="Цалингийн тохиргоо" subtitle="Журналын дансууд, ажил олгогчийн НДШ, хуулийн үзүүлэлт" />
      {!canEdit && (
        <InfoAlert tone="amber" className="mb-3">
          Тохиргоог зөвхөн эзэмшигч, ерөнхий нягтлан бодогч өөрчилнө.
        </InfoAlert>
      )}
      <SettingsForm key={JSON.stringify(settingsQ.data)} settings={settingsQ.data} accounts={accountsQ.data ?? []} canEdit={canEdit} />
      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Хуулийн үзүүлэлт (одоо хүчинтэй)</h2>
        <UnverifiedBanner parameters={paramsQ.data} className="mb-3" />
        <ParametersSummary parameters={paramsQ.data} employerRate={settingsQ.data.employerNdshRate ?? undefined} />
        <p className="mt-3 text-xs text-slate-500">Эдгээр утгыг системийн админ удирдана; хууль өөрчлөгдөхөд шинэ огноотой мөр нэмэгдэнэ.</p>
      </Card>
    </div>
  );
}
