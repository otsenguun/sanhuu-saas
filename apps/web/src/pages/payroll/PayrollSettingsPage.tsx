import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Save, X } from 'lucide-react';
import { OrgUnitKindLabel, PayrollSettingsInput, type Account, type OrgUnit, type OrgUnitKind, type PayrollSettings } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useInsuredTypes, useOrgUnits, usePayrollParameters, usePayrollSettings, useSaveOrgUnit, useSavePayrollSettings } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { InsuredTypesTable, ParametersSummary, UnverifiedBanner } from '@/components/payroll';
import { useToast } from '@/components/toast-context';
import { Button, Card, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { isPostableAccount } from '@/lib/account-tree';
import { canManageInvoicingSettings, canWriteInvoicing } from '@/lib/permissions';

type Key = 'salaryExpenseAccountId' | 'employerNdshExpenseAccountId' | 'salaryPayableAccountId' | 'ndshPayableAccountId' | 'pitPayableAccountId' | 'deductionAccountId' | 'advanceAccountId';

const FIELDS: { key: Key; label: string; types: Account['type'][] }[] = [
  { key: 'salaryExpenseAccountId', label: 'Цалингийн зардал (Дт)', types: ['expense'] },
  { key: 'employerNdshExpenseAccountId', label: 'Ажил олгогчийн НДШ-ийн зардал (Дт)', types: ['expense'] },
  { key: 'salaryPayableAccountId', label: 'Цалингийн өглөг — гарт олгох (Кт)', types: ['liability'] },
  { key: 'ndshPayableAccountId', label: 'НДШ-ийн өглөг (Кт)', types: ['liability'] },
  { key: 'pitPayableAccountId', label: 'ХХОАТ-ын өглөг (Кт)', types: ['liability'] },
  { key: 'deductionAccountId', label: 'Бусад суутгалын данс (Кт)', types: ['asset', 'liability'] },
  { key: 'advanceAccountId', label: 'Урьдчилгааны данс', types: ['asset', 'liability'] },
];

const settingsKeyOf: Record<Key, keyof PayrollSettings> = {
  salaryExpenseAccountId: 'salaryExpenseAccount',
  employerNdshExpenseAccountId: 'employerNdshExpenseAccount',
  salaryPayableAccountId: 'salaryPayableAccount',
  ndshPayableAccountId: 'ndshPayableAccount',
  pitPayableAccountId: 'pitPayableAccount',
  deductionAccountId: 'deductionAccount',
  advanceAccountId: 'advanceAccount',
};

function OrgUnitList({ kind, units, canEdit }: { kind: OrgUnitKind; units: OrgUnit[]; canEdit: boolean }) {
  const save = useSaveOrgUnit();
  const toast = useToast();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const mine = units.filter((u) => u.kind === kind);

  const run = async (id: string | undefined, input: { name: string; isActive: boolean }, done: string) => {
    try {
      await save.mutateAsync({ id, input: { kind, ...input } });
      toast.success(done);
      return true;
    } catch {
      return false;
    }
  };

  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold text-slate-600">{OrgUnitKindLabel[kind]}</h3>
      <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
        {mine.length === 0 && <li className="px-3 py-2 text-slate-500">Бүртгэл алга</li>}
        {mine.map((u) => (
          <li key={u.id} className="flex items-center gap-2 px-3 py-1.5">
            {editing?.id === u.id ? (
              <>
                <Input aria-label="Нэр" className="h-7 flex-1" value={editing.name} onChange={(e) => setEditing({ id: u.id, name: e.target.value })} />
                <Button size="sm" variant="primary" write icon={<Check className="size-3.5" />} loading={save.isPending} onClick={() => void run(u.id, { name: editing.name, isActive: u.isActive }, 'Хадгалагдлаа').then((ok) => ok && setEditing(null))}>
                  Хадгалах
                </Button>
                <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => setEditing(null)}>
                  Болих
                </Button>
              </>
            ) : (
              <>
                <span className={u.isActive ? 'flex-1' : 'flex-1 text-slate-400 line-through'}>{u.name}</span>
                {canEdit && (
                  <>
                    <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => { save.reset(); setEditing({ id: u.id, name: u.name }); }}>
                      Нэр засах
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void run(u.id, { name: u.name, isActive: !u.isActive }, u.isActive ? 'Идэвхгүй болголоо' : 'Идэвхжүүллээ')}>
                      {u.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}
                    </Button>
                  </>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void run(undefined, { name, isActive: true }, 'Нэмэгдлээ').then((ok) => ok && setName(''));
          }}
        >
          <Input aria-label={`Шинэ ${OrgUnitKindLabel[kind].toLowerCase()}`} className="h-8 flex-1" placeholder={`Шинэ ${OrgUnitKindLabel[kind].toLowerCase()}`} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" size="sm" icon={<Plus className="size-3.5" />} disabled={!name.trim()} loading={save.isPending}>
            Нэмэх
          </Button>
        </form>
      )}
      <ErrorAlert className="mt-2" error={save.error} />
    </div>
  );
}

function OrgUnitsCard({ canEdit }: { canEdit: boolean }) {
  const q = useOrgUnits(true);
  return (
    <Card className="mb-4 p-4">
      <h2 className="mb-3 text-sm font-semibold text-slate-800">Салбар, хэлтэс</h2>
      {q.isLoading ? (
        <PageLoader />
      ) : q.error ? (
        <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <OrgUnitList kind="branch" units={q.data ?? []} canEdit={canEdit} />
          <OrgUnitList kind="department" units={q.data ?? []} canEdit={canEdit} />
        </div>
      )}
    </Card>
  );
}

function SettingsForm({ settings, accounts, canEdit }: { settings: PayrollSettings; accounts: Account[]; canEdit: boolean }) {
  const save = useSavePayrollSettings();
  const toast = useToast();
  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const [ids, setIds] = useState<Record<Key, string>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, (settings[settingsKeyOf[f.key]] as { id: string } | null)?.id ?? ''])) as Record<Key, string>,
  );
  const [rate, setRate] = useState(settings.accidentRate);
  const [showErrors, setShowErrors] = useState(false);

  const parsed = PayrollSettingsInput.safeParse({ ...ids, advanceAccountId: ids.advanceAccountId || undefined, accidentRate: rate.trim() });
  const rateError = showErrors && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === 'accidentRate')?.message : undefined;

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
          <Field key={f.key} label={f.label} htmlFor={`pr-${f.key}`} required={f.key !== 'advanceAccountId'} error={showErrors && !ids[f.key] && f.key !== 'advanceAccountId' ? 'Данс сонгоно уу' : undefined}>
            <AccountPicker
              id={`pr-${f.key}`}
              options={postable.filter((a) => f.types.includes(a.type))}
              allAccounts={accounts}
              value={ids[f.key]}
              disabled={!canEdit}
              invalid={showErrors && !ids[f.key] && f.key !== 'advanceAccountId'}
              onChange={(v) => setIds((x) => ({ ...x, [f.key]: v }))}
              className="h-9"
            />
          </Field>
        ))}
        <Field label="ҮОМШӨ-ийн анхдагч хувь (%)" htmlFor="pr-rate" required error={rateError} hint="0.5–2.5; ажил олгогч төлнө. Ажилтны маягтаар өөр хувь тохируулж болно">
          <Input id="pr-rate" inputMode="decimal" className="w-32" value={rate} disabled={!canEdit} invalid={!!rateError} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} />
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
  );
}

export function PayrollSettingsPage() {
  const { company } = useCurrentCompany();
  const canEdit = canManageInvoicingSettings(company?.role);
  const canEditUnits = canWriteInvoicing(company?.role);
  const insuredQ = useInsuredTypes();
  const settingsQ = usePayrollSettings();
  const paramsQ = usePayrollParameters();
  const accountsQ = useAccounts();

  if (settingsQ.isLoading || paramsQ.isLoading || accountsQ.isLoading) return <PageLoader />;
  const err = settingsQ.error ?? paramsQ.error ?? accountsQ.error;
  if (err || !settingsQ.data || !paramsQ.data) return <ErrorAlert error={err ?? 'Тохиргоо олдсонгүй'} onRetry={() => void settingsQ.refetch()} />;

  return (
    <div className="max-w-5xl">
      <PageHeader title="Цалингийн тохиргоо" subtitle="Журналын дансууд, ҮОМШӨ, салбар/хэлтэс, даатгуулагчийн төрөл, хуулийн үзүүлэлт" />
      {!canEdit && (
        <InfoAlert tone="amber" className="mb-3">
          Тохиргоог зөвхөн эзэмшигч, ерөнхий нягтлан бодогч өөрчилнө.
        </InfoAlert>
      )}
      <SettingsForm key={JSON.stringify(settingsQ.data)} settings={settingsQ.data} accounts={accountsQ.data ?? []} canEdit={canEdit} />
      <OrgUnitsCard canEdit={canEditUnits} />
      <Card className="mb-4 p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Даатгуулагчийн төрлийн код ба НДШ-ийн хувь</h2>
        {insuredQ.isLoading ? <PageLoader /> : insuredQ.error ? <ErrorAlert error={insuredQ.error} onRetry={() => void insuredQ.refetch()} /> : <InsuredTypesTable types={insuredQ.data ?? []} />}
        <p className="mt-3 text-xs text-slate-500">Хувь: ажил олгогч / ажилтан (%). Эх сурвалж: НДЕГ, «Ажил олгогчийн НДШ төлөлтийн тайланд бүртгэх даатгуулагчийн төрлийн код» (2025-10-13). Системийн админ удирдана; ажилтан бүрт төрлийн кодыг ажилтны маягтаас сонгоно.</p>
      </Card>
      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Хуулийн үзүүлэлт (одоо хүчинтэй)</h2>
        <UnverifiedBanner parameters={paramsQ.data} className="mb-3" />
        <ParametersSummary parameters={paramsQ.data} />
        <p className="mt-3 text-xs text-slate-500">Эдгээр утгыг системийн админ удирдана; хууль өөрчлөгдөхөд шинэ огноотой мөр нэмэгдэнэ.</p>
      </Card>
    </div>
  );
}
