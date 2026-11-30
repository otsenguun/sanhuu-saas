import { useState } from 'react';
import { Save } from 'lucide-react';
import { EbarimtSettingsInput, type EbarimtSettings } from '@sanhuu/shared';
import { useCurrentCompany, useEbarimtSettings, useSaveEbarimtSettings } from '@/api/hooks';
import { Button, Card, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader, Switch } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { canManageInvoicingSettings } from '@/lib/permissions';
import { formatDateTime } from '@/lib/dates';

type FormState = Omit<EbarimtSettings, 'updatedAt'>;

const fromSettings = ({ updatedAt: _u, ...rest }: EbarimtSettings): FormState => rest;

export function EbarimtSettingsPage() {
  const q = useEbarimtSettings();
  if (q.isLoading) return <PageLoader />;
  if (q.error || !q.data) return <ErrorAlert error={q.error ?? 'Тохиргоо олдсонгүй'} onRetry={() => void q.refetch()} />;
  return <SettingsForm key={JSON.stringify(q.data)} settings={q.data} />;
}

function SettingsForm({ settings }: { settings: EbarimtSettings }) {
  const { company } = useCurrentCompany();
  const canEdit = canManageInvoicingSettings(company?.role);
  const save = useSaveEbarimtSettings();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => fromSettings(settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async () => {
    const parsed = EbarimtSettingsInput.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? '_')] ??= i.message;
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      await save.mutateAsync(parsed.data);
      toast.success('e-barimt тохиргоо хадгалагдлаа');
    } catch {
      /* save.error */
    }
  };

  const text = (key: keyof FormState & string, label: string, hint?: string, placeholder?: string) => (
    <Field label={label} htmlFor={`eb-${key}`} error={errors[key]} hint={hint}>
      <Input
        id={`eb-${key}`}
        value={String(form[key])}
        disabled={!canEdit}
        invalid={!!errors[key]}
        placeholder={placeholder}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  );

  return (
    <div className="max-w-3xl">
      <PageHeader title="e-barimt тохиргоо" subtitle="ТЕГ PosAPI 3.0-тай холбогдох тохиргоо" />
      {!canEdit && <InfoAlert tone="amber" className="mb-3">Тохиргоог зөвхөн эзэмшигч, ерөнхий нягтлан бодогч өөрчилнө.</InfoAlert>}
      <Card className="p-4">
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="flex items-center gap-3 md:col-span-2">
            <Switch label="e-barimt идэвхжүүлэх" checked={form.enabled} disabled={!canEdit} onChange={(v) => set({ enabled: v })} />
            <span className="text-sm text-slate-800">e-barimt идэвхжүүлэх</span>
          </div>
          {errors._ && <p className="text-xs text-red-600 md:col-span-2" role="alert">{errors._}</p>}
          {text('merchantTin', 'ТТД (татвар төлөгчийн дугаар)', '7-14 оронтой тоо', '1234567')}
          {text('districtCode', 'Аймаг/дүүргийн код', '4 оронтой тоо', '0101')}
          {text('branchNo', 'Салбарын дугаар')}
          {text('posNo', 'POS дугаар')}
          <div className="md:col-span-2">{text('posApiBaseUrl', 'PosAPI хаяг', 'Жишээ: http://localhost:7080')}</div>
          {text('defaultClassificationCode', 'Анхдагч ангиллын код', 'Нэхэмжлэхийн мөрөнд ангиллын код байхгүй тул ашиглана')}
          {text('defaultMeasureUnit', 'Анхдагч хэмжих нэгж')}
          <div className="flex items-center gap-3 md:col-span-2">
            <Switch label="Автоматаар хэвлэх" checked={form.autoIssue} disabled={!canEdit} onChange={(v) => set({ autoIssue: v })} />
            <span className="text-sm text-slate-800">Нэхэмжлэх батлахад автоматаар баримт хэвлэх</span>
          </div>
          <div className="md:col-span-2">
            <ErrorAlert error={save.error} />
          </div>
          <div className="flex items-center justify-between md:col-span-2">
            <span className="text-xs text-slate-500">
              {settings.updatedAt ? `Сүүлд шинэчилсэн: ${formatDateTime(settings.updatedAt)}` : 'Тохиргоо хадгалагдаагүй'}
            </span>
            {canEdit && (
              <Button type="submit" variant="primary" icon={<Save className="size-4" />} loading={save.isPending}>
                Хадгалах
              </Button>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}
