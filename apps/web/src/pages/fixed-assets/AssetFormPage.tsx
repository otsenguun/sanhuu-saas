import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ChevronDown, ChevronRight, Save } from 'lucide-react';
import { DepreciationMethod, DepreciationMethodLabel, type Asset, type AssetCategory } from '@sanhuu/shared';
import { useAsset, useAssetCategories, useCurrentCompany, useSaveAsset } from '@/api/hooks';
import { CategorySelect } from '@/components/fixed-assets';
import { MoneyInput } from '@/components/MoneyInput';
import { Button, Card, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader, Select, Textarea } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { today } from '@/lib/dates';
import { applyCategoryDefaults, draftFromAsset, emptyAssetDraft, parseAssetDraft, yearsHint, type AssetDraft } from '@/lib/fixed-assets';
import { canWriteInvoicing } from '@/lib/permissions';

export function AssetFormPage() {
  const { id } = useParams();
  const catQ = useAssetCategories(true);
  const assetQ = useAsset(id);
  if (catQ.isLoading || (id && assetQ.isLoading)) return <PageLoader />;
  const err = catQ.error ?? (id ? assetQ.error : null);
  if (err || !catQ.data || (id && !assetQ.data)) return <ErrorAlert error={err ?? 'Хөрөнгө олдсонгүй'} onRetry={() => void catQ.refetch()} />;
  return <AssetForm key={assetQ.data?.id ?? 'new'} asset={assetQ.data ?? null} categories={catQ.data} />;
}

function AssetForm({ asset, categories }: { asset: Asset | null; categories: AssetCategory[] }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const save = useSaveAsset();
  const [draft, setDraft] = useState<AssetDraft>(() => (asset ? draftFromAsset(asset) : emptyAssetDraft(today())));
  const [errors, setErrors] = useState<Partial<Record<keyof AssetDraft, string>>>({});
  const hasOpening = !!(draft.openingAccumulatedDepreciation || draft.openingTaxAccumulatedDepreciation || draft.openingPeriod);
  const [openingOpen, setOpeningOpen] = useState(hasOpening);

  const canEdit = canWriteInvoicing(company?.role);
  const active = asset?.status === 'active';
  const locked = !!asset && asset.status === 'disposed';
  /** Ашиглалтад орсон хөрөнгө: зөвхөн нэр, байршил, хариуцагч, тайлбар */
  const lockCore = active || locked;
  const lockAll = locked || !canEdit;

  const set = (patch: Partial<AssetDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const err = (k: keyof AssetDraft) => errors[k];

  const pickCategory = (catId: string) => {
    const cat = categories.find((c) => c.id === catId);
    setDraft((d) => (cat ? applyCategoryDefaults(d, cat) : { ...d, categoryId: catId }));
  };

  const submit = async () => {
    const r = parseAssetDraft(draft);
    if (!r.ok) {
      setErrors(r.errors);
      if (r.errors.openingAccumulatedDepreciation || r.errors.openingTaxAccumulatedDepreciation || r.errors.openingPeriod) setOpeningOpen(true);
      return;
    }
    setErrors({});
    try {
      const saved = await save.mutateAsync({ id: asset?.id, input: r.data });
      toast.success(asset ? 'Хөрөнгө шинэчлэгдлээ' : 'Хөрөнгө бүртгэгдлээ (ноорог)');
      navigate(`/fixed-assets/assets/${saved.id}`, { replace: !asset });
    } catch {
      /* save.error */
    }
  };

  const money = (k: 'cost' | 'salvageValue' | 'openingAccumulatedDepreciation' | 'openingTaxAccumulatedDepreciation', id: string, disabled: boolean) => (
    <MoneyInput id={id} value={draft[k]} disabled={disabled} invalid={!!err(k)} className="h-9 w-full rounded-md border border-slate-300 px-2.5 text-right text-sm tabular-nums" onValueChange={(v) => set({ [k]: v })} />
  );

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={asset ? `Хөрөнгө засах: ${asset.code}` : 'Шинэ хөрөнгө'}
        subtitle={active ? 'Ашиглалтад орсон хөрөнгийн зөвхөн нэр, байршил, хариуцагч, тайлбарыг засна' : 'Хадгалсны дараа ноорог төлөвтэй байна; ашиглалтад оруулснаар журнал үүснэ'}
        back={
          <Link to={asset ? `/fixed-assets/assets/${asset.id}` : '/fixed-assets/assets'} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> {asset ? 'Хөрөнгийн дэлгэрэнгүй' : 'Хөрөнгийн жагсаалт'}
          </Link>
        }
      />
      {!canEdit && <InfoAlert tone="amber" className="mb-3">Хөрөнгө бүртгэх эрх танд байхгүй (зөвхөн харах эрхтэй).</InfoAlert>}
      {locked && <InfoAlert tone="amber" className="mb-3">Данснаас хассан хөрөнгийг засах боломжгүй.</InfoAlert>}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Card className="grid gap-4 p-4 md:grid-cols-2">
          <Field label="Инвентарийн дугаар" htmlFor="fa-code" required error={err('code')}>
            <Input id="fa-code" value={draft.code} maxLength={40} disabled={lockCore || lockAll} invalid={!!err('code')} onChange={(e) => set({ code: e.target.value })} />
          </Field>
          <Field label="Нэр" htmlFor="fa-name" required error={err('name')}>
            <Input id="fa-name" value={draft.name} maxLength={300} disabled={lockAll} invalid={!!err('name')} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Ангилал" htmlFor="fa-cat" required error={err('categoryId')} hint="Ангилал сонгоход арга, ашиглах хугацаа автоматаар бөглөгдөнө">
            <CategorySelect id="fa-cat" categories={categories} value={draft.categoryId} disabled={lockCore || lockAll} invalid={!!err('categoryId')} onChange={pickCategory} />
          </Field>
          <Field label="Элэгдлийн арга" htmlFor="fa-method" error={err('method')}>
            <Select id="fa-method" value={draft.method} disabled={lockCore || lockAll} onChange={(e) => set({ method: e.target.value as DepreciationMethod })}>
              {DepreciationMethod.options.map((m) => (
                <option key={m} value={m}>
                  {DepreciationMethodLabel[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Олж авсан огноо" htmlFor="fa-acq" required error={err('acquisitionDate')}>
            <Input id="fa-acq" type="date" className="w-44" value={draft.acquisitionDate} disabled={lockCore || lockAll} invalid={!!err('acquisitionDate')} onChange={(e) => set({ acquisitionDate: e.target.value })} />
          </Field>
          <Field label="Ашиглалтад орсон огноо" htmlFor="fa-svc" required error={err('inServiceDate')} hint="Элэгдэл дараа сараас эхэлнэ">
            <Input id="fa-svc" type="date" className="w-44" value={draft.inServiceDate} min={draft.acquisitionDate} disabled={lockCore || lockAll} invalid={!!err('inServiceDate')} onChange={(e) => set({ inServiceDate: e.target.value })} />
          </Field>
          <Field label="Анхны өртөг" htmlFor="fa-cost" required error={err('cost')}>
            {money('cost', 'fa-cost', lockCore || lockAll)}
          </Field>
          <Field label="Үлдэх өртөг" htmlFor="fa-salvage" error={err('salvageValue')} hint="Элэгдүүлэхгүй үлдэх дүн">
            {money('salvageValue', 'fa-salvage', lockCore || lockAll)}
          </Field>
          <Field label="Ашиглах хугацаа (сар)" htmlFor="fa-life" required error={err('usefulLifeMonths')} hint={yearsHint(draft.usefulLifeMonths) || undefined}>
            <Input id="fa-life" inputMode="numeric" className="w-32" value={draft.usefulLifeMonths} disabled={lockCore || lockAll} invalid={!!err('usefulLifeMonths')} onChange={(e) => set({ usefulLifeMonths: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label="Татварын элэгдүүлэх хугацаа (сар)" htmlFor="fa-taxlife" required error={err('taxUsefulLifeMonths')} hint={yearsHint(draft.taxUsefulLifeMonths) || undefined}>
            <Input id="fa-taxlife" inputMode="numeric" className="w-32" value={draft.taxUsefulLifeMonths} disabled={lockCore || lockAll} invalid={!!err('taxUsefulLifeMonths')} onChange={(e) => set({ taxUsefulLifeMonths: e.target.value.replace(/\D/g, '') })} />
          </Field>
          {draft.method === 'declining_balance' && (
            <Field label="Бууруулах коэффициент" htmlFor="fa-factor" error={err('decliningFactor')} hint="Жишээ нь 2 = давхар бууруулах">
              <Input id="fa-factor" inputMode="decimal" className="w-32" value={draft.decliningFactor} disabled={lockCore || lockAll} invalid={!!err('decliningFactor')} onChange={(e) => set({ decliningFactor: e.target.value })} />
            </Field>
          )}
          <Field label="Байршил" htmlFor="fa-loc" error={err('location')}>
            <Input id="fa-loc" value={draft.location} maxLength={200} disabled={lockAll} onChange={(e) => set({ location: e.target.value })} />
          </Field>
          <Field label="Хариуцсан ажилтан" htmlFor="fa-resp" error={err('responsiblePerson')}>
            <Input id="fa-resp" value={draft.responsiblePerson} maxLength={200} disabled={lockAll} onChange={(e) => set({ responsiblePerson: e.target.value })} />
          </Field>
          <Field label="Тайлбар" htmlFor="fa-desc" className="md:col-span-2" error={err('description')}>
            <Textarea id="fa-desc" rows={2} maxLength={500} value={draft.description} disabled={lockAll} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </Card>

        <Card>
          <button type="button" onClick={() => setOpeningOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium text-slate-800" aria-expanded={openingOpen}>
            {openingOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            Өмнөх системээс шилжүүлэх
            <span className="text-xs font-normal text-slate-500">(хуримтлагдсан элэгдлийн эхний үлдэгдэл)</span>
          </button>
          {openingOpen && (
            <div className="grid gap-4 border-t border-slate-200 p-4 md:grid-cols-3">
              <Field label="Хуримтлагдсан элэгдэл" htmlFor="fa-oacc" error={err('openingAccumulatedDepreciation')}>
                {money('openingAccumulatedDepreciation', 'fa-oacc', lockCore || lockAll)}
              </Field>
              <Field label="Татварын хуримтлагдсан элэгдэл" htmlFor="fa-otax" error={err('openingTaxAccumulatedDepreciation')}>
                {money('openingTaxAccumulatedDepreciation', 'fa-otax', lockCore || lockAll)}
              </Field>
              <Field label="Эхний үлдэгдлийн сар" htmlFor="fa-operiod" error={err('openingPeriod')} hint="Энэ сарын эцсийн үлдэгдэл">
                <Input id="fa-operiod" type="month" className="w-44" value={draft.openingPeriod} disabled={lockCore || lockAll} invalid={!!err('openingPeriod')} onChange={(e) => set({ openingPeriod: e.target.value })} />
              </Field>
            </div>
          )}
        </Card>

        <ErrorAlert error={save.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={() => navigate(-1)} disabled={save.isPending}>
            Болих
          </Button>
          {!lockAll && (
            <Button type="submit" variant="primary" write icon={<Save className="size-4" />} loading={save.isPending}>
              Хадгалах
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
