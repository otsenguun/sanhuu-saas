import { useState, type FormEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Search, X } from 'lucide-react';
import {
  ORG_REGNO_REGEX,
  PERSON_REGNO_REGEX,
  PartnerType,
  PartnerTypeLabel,
  type Partner,
  type RegistryLookupResult,
} from '@sanhuu/shared';
import { useRegistryLookup, useSavePartner } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { Button, Checkbox, ErrorAlert, Field, InfoAlert, Input, Modal, Select, Switch, Textarea } from './ui';
import { useToast } from './toast-context';

const regnoFor = (type: PartnerType) => (type === 'organization' ? ORG_REGNO_REGEX : PERSON_REGNO_REGEX);
const normRegNo = (v: string) => v.trim().toUpperCase();

const PartnerForm = z
  .object({
    type: PartnerType,
    name: z.string().trim().min(2).max(200),
    registrationNumber: z.string(),
    isVatPayer: z.boolean(),
    isCustomer: z.boolean(),
    isSupplier: z.boolean(),
    phone: z.string().max(50),
    email: z.union([z.literal(''), z.string().trim().email('Имэйл хаяг буруу байна')]),
    address: z.string().max(500),
    note: z.string().max(1000),
    isActive: z.boolean(),
  })
  .refine((v) => !v.registrationNumber.trim() || regnoFor(v.type).test(normRegNo(v.registrationNumber)), {
    message: 'Регистрийн дугаар буруу (байгууллага: 7 оронтой, хувь хүн: УБ12345678)',
    path: ['registrationNumber'],
  });
type PartnerForm = z.infer<typeof PartnerForm>;

export type PartnerDialogState =
  | { mode: 'create'; initial?: Partial<Pick<Partner, 'name' | 'registrationNumber' | 'type' | 'isCustomer' | 'isSupplier'>> }
  | { mode: 'edit'; partner: Partner }
  | null;

/** Харилцагч үүсгэх / засах. Хадгалсны дараа `onSaved` дуудагдана (PartnerPicker-ийн шууд үүсгэлтэд). */
export function PartnerDialog({
  state,
  onClose,
  onSaved,
}: {
  state: PartnerDialogState;
  onClose: () => void;
  onSaved?: (partner: Partner) => void;
}) {
  return (
    <Modal open={!!state} onClose={onClose} title={state?.mode === 'edit' ? 'Харилцагч засах' : 'Шинэ харилцагч'} size="lg">
      {state && (
        <PartnerFormBody key={state.mode === 'edit' ? state.partner.id : 'new'} state={state} onClose={onClose} onSaved={onSaved} />
      )}
    </Modal>
  );
}

function PartnerFormBody({
  state,
  onClose,
  onSaved,
}: {
  state: NonNullable<PartnerDialogState>;
  onClose: () => void;
  onSaved?: (partner: Partner) => void;
}) {
  const toast = useToast();
  const save = useSavePartner();
  const lookup = useRegistryLookup();
  const [lookupResult, setLookupResult] = useState<RegistryLookupResult | null>(null);
  const editing = state.mode === 'edit' ? state.partner : null;
  const [bankAccounts, setBankAccounts] = useState<string[]>(editing?.bankAccounts ?? []);
  const [bankDraft, setBankDraft] = useState('');
  const addBank = () => {
    const v = bankDraft.trim();
    if (v.length >= 3 && v.length <= 64 && !bankAccounts.includes(v) && bankAccounts.length < 20) setBankAccounts([...bankAccounts, v]);
    setBankDraft('');
  };
  const initial = state.mode === 'create' ? (state.initial ?? {}) : {};

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<PartnerForm>({
    resolver: zodResolver(PartnerForm),
    defaultValues: editing
      ? {
          type: editing.type,
          name: editing.name,
          registrationNumber: editing.registrationNumber ?? '',
          isVatPayer: editing.isVatPayer,
          isCustomer: editing.isCustomer,
          isSupplier: editing.isSupplier,
          phone: editing.phone ?? '',
          email: editing.email ?? '',
          address: editing.address ?? '',
          note: editing.note ?? '',
          isActive: editing.isActive,
        }
      : {
          type: initial.type ?? 'organization',
          name: initial.name ?? '',
          registrationNumber: initial.registrationNumber ?? '',
          isVatPayer: false,
          isCustomer: initial.isCustomer ?? true,
          isSupplier: initial.isSupplier ?? false,
          phone: '',
          email: '',
          address: '',
          note: '',
          isActive: true,
        },
  });

  const type = useWatch({ control, name: 'type' });
  const regNo = normRegNo(useWatch({ control, name: 'registrationNumber' }) ?? '');
  const isActive = useWatch({ control, name: 'isActive' });
  const regNoValid = regnoFor(type).test(regNo);

  const doLookup = async () => {
    setLookupResult(null);
    if (!regNoValid) return;
    try {
      const r = await lookup.mutateAsync(regNo);
      setLookupResult(r);
      if (r.found) {
        if (r.name) setValue('name', r.name, { shouldValidate: true, shouldDirty: true });
        if (r.isVatPayer !== null) setValue('isVatPayer', r.isVatPayer, { shouldDirty: true });
      }
    } catch {
      /* lookup.error-оор харуулна */
    }
  };

  const onSubmit = handleSubmit(async (v) => {
    const common = {
      type: v.type,
      name: v.name.trim(),
      registrationNumber: v.registrationNumber.trim() ? normRegNo(v.registrationNumber) : null,
      isVatPayer: v.isVatPayer,
      isCustomer: v.isCustomer,
      isSupplier: v.isSupplier,
      phone: v.phone.trim() || null,
      email: v.email.trim() || null,
      address: v.address.trim() || null,
      note: v.note.trim() || null,
      bankAccounts: (bankDraft.trim().length >= 3 && !bankAccounts.includes(bankDraft.trim()) ? [...bankAccounts, bankDraft.trim()] : bankAccounts).slice(0, 20),
    };
    try {
      const saved = editing
        ? await save.mutateAsync({ id: editing.id, update: { ...common, isActive: v.isActive } })
        : await save.mutateAsync({ create: common });
      toast.success(editing ? `${saved.name} шинэчлэгдлээ` : `${saved.code} ${saved.name} бүртгэгдлээ`);
      onSaved?.(saved);
      onClose();
    } catch {
      /* save.error-оор харуулна */
    }
  });

  // Dialog нь portal-оор render хийгддэг ч React-ийн event эцэг form руу дамждаг тул зогсооно
  const submit = (e: FormEvent) => {
    e.stopPropagation();
    void onSubmit(e);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {editing && (
        <div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-sm">
          <div>
            <span className="text-xs text-slate-500">Код </span>
            <span className="font-mono font-medium text-slate-900">{editing.code}</span>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            {isActive ? 'Идэвхтэй' : 'Идэвхгүй'}
            <Switch checked={isActive} onChange={(c) => setValue('isActive', c, { shouldDirty: true })} label="Идэвхтэй эсэх" />
          </label>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <Field label="Төрөл" htmlFor="partner-type" required>
          <Select id="partner-type" {...register('type', { onChange: () => setLookupResult(null) })}>
            {PartnerType.options.map((t) => (
              <option key={t} value={t}>
                {PartnerTypeLabel[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Регистрийн дугаар"
          htmlFor="partner-regno"
          error={errors.registrationNumber?.message}
          hint={type === 'organization' ? '7 оронтой тоо' : '2 кирилл үсэг + 8 тоо, жишээ: УБ12345678'}
        >
          <div className="flex gap-2">
            <Input
              id="partner-regno"
              className="uppercase"
              maxLength={10}
              autoComplete="off"
              invalid={!!errors.registrationNumber}
              {...register('registrationNumber', { onChange: () => setLookupResult(null) })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void doLookup();
                }
              }}
            />
            <Button
              icon={<Search className="size-4" />}
              loading={lookup.isPending}
              disabled={!regNoValid}
              title={regNoValid ? 'Татварын нээлттэй мэдээллээс нэр, НӨАТ төлөгч эсэхийг татна' : 'Эхлээд зөв регистр оруулна уу'}
              onClick={() => void doLookup()}
            >
              Регистрээр хайх
            </Button>
          </div>
        </Field>
      </div>

      {lookup.error ? (
        <InfoAlert tone="amber">Регистрээр хайх үед алдаа гарлаа: {errorMessage(lookup.error)}. Мэдээллээ гараар оруулна уу.</InfoAlert>
      ) : lookupResult && lookupResult.registrationNumber === regNo ? (
        lookupResult.found ? (
          <InfoAlert>
            Татварын бүртгэлээс олдлоо: <b>{lookupResult.name}</b>
            {lookupResult.isVatPayer !== null && <> · {lookupResult.isVatPayer ? 'НӨАТ төлөгч' : 'НӨАТ төлөгч биш'}</>}
            {lookupResult.isCityTaxPayer && <> · НХАТ төлөгч</>}. Нэр, НӨАТ-ын мэдээллийг бөглөлөө.
          </InfoAlert>
        ) : (
          <InfoAlert>Татварын нээлттэй мэдээллээс {lookupResult.registrationNumber} регистр олдсонгүй. Мэдээллээ гараар оруулна уу.</InfoAlert>
        )
      ) : null}

      <Field label="Нэр" htmlFor="partner-name" error={errors.name?.message} required>
        <Input id="partner-name" maxLength={200} invalid={!!errors.name} {...register('name')} />
      </Field>

      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox label="НӨАТ төлөгч" {...register('isVatPayer')} />
        <Checkbox label="Худалдан авагч (авлага)" {...register('isCustomer')} />
        <Checkbox label="Нийлүүлэгч (өглөг)" {...register('isSupplier')} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Утас" htmlFor="partner-phone" error={errors.phone?.message}>
          <Input id="partner-phone" maxLength={50} autoComplete="off" {...register('phone')} />
        </Field>
        <Field label="Имэйл" htmlFor="partner-email" error={errors.email?.message}>
          <Input id="partner-email" type="email" autoComplete="off" invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Хаяг" htmlFor="partner-address" error={errors.address?.message} className="sm:col-span-2">
          <Input id="partner-address" maxLength={500} {...register('address')} />
        </Field>
        <Field label="Банкны дансны дугаарууд" htmlFor="partner-bank" className="sm:col-span-2" hint="Банкны хуулга тулгахад харилцагчийг дансаар таниулна">
          <div className="space-y-2">
            {bankAccounts.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {bankAccounts.map((b) => (
                  <span key={b} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700">
                    {b}
                    <button type="button" aria-label={`${b} устгах`} className="text-slate-400 hover:text-red-600" onClick={() => setBankAccounts(bankAccounts.filter((x) => x !== b))}>
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Input
                id="partner-bank"
                value={bankDraft}
                maxLength={64}
                placeholder="Дансны дугаар"
                onChange={(e) => setBankDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    addBank();
                  }
                }}
              />
              <Button onClick={addBank} icon={<Plus className="size-4" />} disabled={bankDraft.trim().length < 3}>
                Нэмэх
              </Button>
            </div>
          </div>
        </Field>
        <Field label="Тэмдэглэл" htmlFor="partner-note" error={errors.note?.message} className="sm:col-span-2">
          <Textarea id="partner-note" rows={2} maxLength={1000} {...register('note')} />
        </Field>
      </div>

      <ErrorAlert error={save.error} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button onClick={onClose} disabled={save.isPending}>
          Болих
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {editing ? 'Хадгалах' : 'Бүртгэх'}
        </Button>
      </div>
    </form>
  );
}
