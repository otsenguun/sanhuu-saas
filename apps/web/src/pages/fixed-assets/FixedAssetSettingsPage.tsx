import { useMemo, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import {
  AssetCategoryInput,
  DepreciationMethod,
  DepreciationMethodLabel,
  FixedAssetSettingsInput,
  type Account,
  type AssetCategory,
  type FixedAssetSettings,
} from '@sanhuu/shared';
import { useAccounts, useAssetCategories, useCurrentCompany, useFixedAssetSettings, useSaveAssetCategory, useSaveFixedAssetSettings } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Badge, Button, Card, Checkbox, ErrorAlert, Field, InfoAlert, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { FaHead } from '@/components/fixed-assets';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { yearsHint } from '@/lib/fixed-assets';
import { canManageInvoicingSettings } from '@/lib/permissions';

type CatDraft = {
  code: string;
  name: string;
  isIntangible: boolean;
  assetAccountId: string;
  accumulatedAccountId: string;
  expenseAccountId: string;
  defaultMethod: DepreciationMethod;
  defaultUsefulLifeMonths: string;
  taxUsefulLifeMonths: string;
  isActive: boolean;
};

const draftOf = (c: AssetCategory | null): CatDraft => ({
  code: c?.code ?? '',
  name: c?.name ?? '',
  isIntangible: c?.isIntangible ?? false,
  assetAccountId: c?.assetAccount.id ?? '',
  accumulatedAccountId: c?.accumulatedAccount.id ?? '',
  expenseAccountId: c?.expenseAccount.id ?? '',
  defaultMethod: c?.defaultMethod ?? 'straight_line',
  defaultUsefulLifeMonths: c ? String(c.defaultUsefulLifeMonths) : '',
  taxUsefulLifeMonths: c ? String(c.taxUsefulLifeMonths) : '',
  isActive: c?.isActive ?? true,
});

const int = (v: string): number => (/^\d+$/.test(v) ? Number(v) : Number.NaN);

function CategoryDialog({ category, accounts, onClose }: { category: AssetCategory | null; accounts: Account[]; onClose: () => void }) {
  const save = useSaveAssetCategory();
  const toast = useToast();
  const [d, setD] = useState<CatDraft>(() => draftOf(category));
  const [showErrors, setShowErrors] = useState(false);
  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const set = (patch: Partial<CatDraft>) => setD((x) => ({ ...x, ...patch }));
  const parsed = AssetCategoryInput.safeParse({ ...d, defaultUsefulLifeMonths: int(d.defaultUsefulLifeMonths), taxUsefulLifeMonths: int(d.taxUsefulLifeMonths) });
  const issue = (k: string) => (showErrors && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === k)?.message : undefined);
  const acctErr = (k: keyof CatDraft) => (showErrors && !d[k] ? 'Данс сонгоно уу' : undefined);

  const submit = async () => {
    setShowErrors(true);
    if (!parsed.success) return;
    try {
      await save.mutateAsync({ id: category?.id, input: parsed.data });
      toast.success(category ? 'Ангилал шинэчлэгдлээ' : 'Ангилал нэмэгдлээ');
      onClose();
    } catch {
      /* save.error */
    }
  };

  const picker = (id: string, label: string, key: 'assetAccountId' | 'accumulatedAccountId' | 'expenseAccountId', types: Account['type'][]) => (
    <Field label={label} htmlFor={id} required error={acctErr(key)}>
      <AccountPicker id={id} options={postable.filter((a) => types.includes(a.type))} allAccounts={accounts} value={d[key]} invalid={!!acctErr(key)} onChange={(v) => set({ [key]: v })} className="h-9" />
    </Field>
  );

  return (
    <Modal
      open
      size="lg"
      onClose={save.isPending ? () => {} : onClose}
      title={category ? 'Ангилал засах' : 'Шинэ ангилал'}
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
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Код" htmlFor="cat-code" required error={issue('code')}>
          <Input id="cat-code" value={d.code} maxLength={20} data-autofocus invalid={!!issue('code')} onChange={(e) => set({ code: e.target.value })} />
        </Field>
        <Field label="Нэр" htmlFor="cat-name" required error={issue('name')}>
          <Input id="cat-name" value={d.name} maxLength={200} invalid={!!issue('name')} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        {picker('cat-asset', 'Хөрөнгийн данс', 'assetAccountId', ['asset'])}
        {picker('cat-accum', 'Хуримтлагдсан элэгдлийн данс', 'accumulatedAccountId', ['asset'])}
        {picker('cat-exp', 'Элэгдлийн зардлын данс', 'expenseAccountId', ['expense'])}
        <Field label="Элэгдлийн арга" htmlFor="cat-method">
          <Select id="cat-method" value={d.defaultMethod} onChange={(e) => set({ defaultMethod: e.target.value as DepreciationMethod })}>
            {DepreciationMethod.options.map((m) => (
              <option key={m} value={m}>
                {DepreciationMethodLabel[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ашиглах хугацаа (сар)" htmlFor="cat-life" required error={issue('defaultUsefulLifeMonths')} hint={yearsHint(d.defaultUsefulLifeMonths) || undefined}>
          <Input id="cat-life" inputMode="numeric" className="w-32" value={d.defaultUsefulLifeMonths} invalid={!!issue('defaultUsefulLifeMonths')} onChange={(e) => set({ defaultUsefulLifeMonths: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <Field label="Татварын хугацаа (сар)" htmlFor="cat-tax" required error={issue('taxUsefulLifeMonths')} hint={yearsHint(d.taxUsefulLifeMonths) || 'ААНОАТ-ын хуулиар баталгаажуулна'}>
          <Input id="cat-tax" inputMode="numeric" className="w-32" value={d.taxUsefulLifeMonths} invalid={!!issue('taxUsefulLifeMonths')} onChange={(e) => set({ taxUsefulLifeMonths: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <div className="flex items-end gap-6 pb-1">
          <Checkbox label="Биет бус хөрөнгө" checked={d.isIntangible} onChange={(e) => set({ isIntangible: e.target.checked })} />
          <Checkbox label="Идэвхтэй" checked={d.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
        </div>
        <div className="md:col-span-2">
          {category && category.activeAssetCount > 0 && <InfoAlert tone="amber">Идэвхтэй хөрөнгөтэй ({category.activeAssetCount}) ангиллын дансыг өөрчлөх боломжгүй.</InfoAlert>}
          <ErrorAlert error={save.error} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function SettingsCard({ settings, accounts, canEdit }: { settings: FixedAssetSettings; accounts: Account[]; canEdit: boolean }) {
  const save = useSaveFixedAssetSettings();
  const toast = useToast();
  const [gain, setGain] = useState(settings.gainAccount?.id ?? '');
  const [loss, setLoss] = useState(settings.lossAccount?.id ?? '');
  const [showErrors, setShowErrors] = useState(false);
  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);

  const submit = async () => {
    setShowErrors(true);
    const parsed = FixedAssetSettingsInput.safeParse({ gainAccountId: gain, lossAccountId: loss });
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
      <h2 className="mb-3 text-sm font-semibold text-slate-800">Данснаас хасалтын дансууд</h2>
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Данснаас хассаны олз (Кт)" htmlFor="fa-gain" required error={showErrors && !gain ? 'Данс сонгоно уу' : undefined}>
          <AccountPicker id="fa-gain" options={postable.filter((a) => a.type === 'revenue')} allAccounts={accounts} value={gain} disabled={!canEdit} invalid={showErrors && !gain} onChange={setGain} className="h-9" />
        </Field>
        <Field label="Данснаас хассаны гарз (Дт)" htmlFor="fa-loss" required error={showErrors && !loss ? 'Данс сонгоно уу' : undefined}>
          <AccountPicker id="fa-loss" options={postable.filter((a) => a.type === 'expense')} allAccounts={accounts} value={loss} disabled={!canEdit} invalid={showErrors && !loss} onChange={setLoss} className="h-9" />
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

export function FixedAssetSettingsPage() {
  const { company } = useCurrentCompany();
  const canEdit = canManageInvoicingSettings(company?.role);
  const settingsQ = useFixedAssetSettings();
  const catsQ = useAssetCategories(true);
  const accountsQ = useAccounts();
  const [dialog, setDialog] = useState<{ category: AssetCategory | null } | null>(null);

  if (settingsQ.isLoading || catsQ.isLoading || accountsQ.isLoading) return <PageLoader />;
  const err = settingsQ.error ?? catsQ.error ?? accountsQ.error;
  if (err || !settingsQ.data || !catsQ.data) return <ErrorAlert error={err ?? 'Тохиргоо олдсонгүй'} onRetry={() => void settingsQ.refetch()} />;
  const accounts = accountsQ.data ?? [];

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Үндсэн хөрөнгийн тохиргоо"
        subtitle="Данснаас хасалтын дансууд, хөрөнгийн ангилал"
        actions={
          canEdit && (
            <Button variant="primary" write icon={<Plus className="size-4" />} onClick={() => setDialog({ category: null })}>
              Шинэ ангилал
            </Button>
          )
        }
      />
      {!canEdit && (
        <InfoAlert tone="amber" className="mb-3">
          Тохиргоог зөвхөн эзэмшигч, ерөнхий нягтлан бодогч өөрчилнө.
        </InfoAlert>
      )}
      <SettingsCard key={JSON.stringify(settingsQ.data)} settings={settingsQ.data} accounts={accounts} canEdit={canEdit} />
      <Card>
        <table className="w-full text-sm">
          <FaHead>
            <th className="w-24 px-3 py-2">Код</th>
            <th className="px-3 py-2">Нэр</th>
            <th className="px-3 py-2">Данс (хөрөнгө / элэгдэл / зардал)</th>
            <th className="px-3 py-2">Арга</th>
            <th className="px-3 py-2 text-right">Хугацаа</th>
            <th className="px-3 py-2 text-right">Татварын</th>
            <th className="w-28 px-3 py-2">Төлөв</th>
          </FaHead>
          <tbody className="divide-y divide-slate-100">
            {catsQ.data.map((c) => (
              <tr key={c.id} onClick={() => canEdit && setDialog({ category: c })} className={canEdit ? 'cursor-pointer hover:bg-blue-50/50' : ''}>
                <td className="px-3 py-1.5 font-mono text-xs">{c.code}</td>
                <td className="px-3 py-1.5">
                  {c.name} {c.isIntangible && <Badge tone="blue">Биет бус</Badge>}
                </td>
                <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-slate-600">
                  {c.assetAccount.code} / {c.accumulatedAccount.code} / {c.expenseAccount.code}
                </td>
                <td className="px-3 py-1.5 text-slate-600">{DepreciationMethodLabel[c.defaultMethod]}</td>
                <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">
                  {c.defaultUsefulLifeMonths} сар <span className="text-xs text-slate-500">({yearsHint(c.defaultUsefulLifeMonths)})</span>
                </td>
                <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">
                  {c.taxUsefulLifeMonths} сар <span className="text-xs text-slate-500">({yearsHint(c.taxUsefulLifeMonths)})</span>
                </td>
                <td className="px-3 py-1.5">
                  <Badge tone={c.isActive ? 'green' : 'gray'}>{c.isActive ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {dialog && <CategoryDialog category={dialog.category} accounts={accounts} onClose={() => setDialog(null)} />}
    </div>
  );
}
