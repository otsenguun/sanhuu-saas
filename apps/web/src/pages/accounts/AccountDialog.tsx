import { useEffect, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AccountType,
  AccountTypeLabel,
  CreateAccountInput,
  CurrencyCode,
  CurrencyLabel,
  NormalBalance,
  PartnerLedgerLabel,
  type Account,
} from '@sanhuu/shared';
import { useCreateAccount, useUpdateAccount } from '@/api/hooks';
import { buildAccountTree, descendantIds, flattenTree } from '@/lib/account-tree';
import { Button, Checkbox, ErrorAlert, Field, Input, Modal, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';

const AccountForm = z.object({
  code: CreateAccountInput.shape.code,
  name: CreateAccountInput.shape.name,
  type: AccountType,
  parentId: z.string(),
  isGroup: z.boolean(),
  normalBalance: z.union([NormalBalance, z.literal('')]),
  partnerLedger: z.enum(['', 'receivable', 'payable']),
  currency: z.union([CurrencyCode, z.literal('')]),
});
type AccountForm = z.infer<typeof AccountForm>;

const NORMAL_LABEL = { debit: 'Дебит', credit: 'Кредит' } as const;

export type AccountDialogState =
  | { mode: 'create'; parent?: Account | null }
  | { mode: 'edit'; account: Account }
  | null;

export function AccountDialog({
  state,
  accounts,
  onClose,
}: {
  state: AccountDialogState;
  accounts: Account[];
  onClose: () => void;
}) {
  return (
    <Modal
      open={!!state}
      onClose={onClose}
      title={state?.mode === 'edit' ? 'Данс засах' : 'Данс нэмэх'}
      size="md"
    >
      {state && <AccountFormBody key={state.mode === 'edit' ? state.account.id : (state.parent?.id ?? 'root')} state={state} accounts={accounts} onClose={onClose} />}
    </Modal>
  );
}

function AccountFormBody({
  state,
  accounts,
  onClose,
}: {
  state: NonNullable<AccountDialogState>;
  accounts: Account[];
  onClose: () => void;
}) {
  const toast = useToast();
  const create = useCreateAccount();
  const update = useUpdateAccount();
  const editing = state.mode === 'edit' ? state.account : null;
  const presetParent = state.mode === 'create' ? (state.parent ?? null) : null;

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<AccountForm>({
    resolver: zodResolver(AccountForm),
    defaultValues: editing
      ? {
          code: editing.code,
          name: editing.name,
          type: editing.type,
          parentId: editing.parentId ?? '',
          isGroup: editing.isGroup,
          normalBalance: editing.normalBalance,
          partnerLedger: editing.partnerLedger ?? '',
          currency: editing.currency ?? '',
        }
      : {
          code: presetParent ? presetParent.code : '',
          name: '',
          type: presetParent?.type ?? 'asset',
          parentId: presetParent?.id ?? '',
          isGroup: false,
          normalBalance: '',
          partnerLedger: '',
          currency: '',
        },
  });

  const type = useWatch({ control, name: 'type' });
  const parentId = useWatch({ control, name: 'parentId' });
  const isGroupW = useWatch({ control, name: 'isGroup' });
  const effType = editing ? editing.type : type;
  const canLedger = (editing ? !editing.isGroup : !isGroupW) && (effType === 'asset' || effType === 'liability');

  // Эцэг болох боломжтой: ижил төрлийн бүлэг данс (засахад өөрөө болон үр удам биш)
  const parentOptions = useMemo(() => {
    const excluded = editing ? new Set([editing.id, ...descendantIds(accounts, editing.id)]) : new Set<string>();
    const groups = accounts.filter((a) => a.isGroup && a.type === type && !excluded.has(a.id));
    const ids = new Set(groups.map((g) => g.id));
    return flattenTree(buildAccountTree(groups)).filter((n) => ids.has(n.id));
  }, [accounts, type, editing]);

  useEffect(() => {
    if (parentId && !parentOptions.some((p) => p.id === parentId)) setValue('parentId', '');
  }, [parentId, parentOptions, setValue]);

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  const onSubmit = handleSubmit(async (v) => {
    try {
      if (editing) {
        await update.mutateAsync({
          id: editing.id,
          input: {
            name: v.name.trim(),
            parentId: v.parentId || null,
            ...(canLedger ? { partnerLedger: v.partnerLedger || null, currency: v.currency || null } : {}),
          },
        });
        toast.success('Данс шинэчлэгдлээ');
      } else {
        await create.mutateAsync({
          code: v.code,
          name: v.name.trim(),
          type: v.type,
          parentId: v.parentId || null,
          isGroup: v.isGroup,
          partnerLedger: canLedger && v.partnerLedger ? v.partnerLedger : null,
          currency: canLedger && v.currency ? v.currency : null,
          ...(v.normalBalance ? { normalBalance: v.normalBalance } : {}),
        });
        toast.success(`${v.code} данс нэмэгдлээ`);
      }
      onClose();
    } catch {
      /* error-оор харуулна */
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {editing && (
        <dl className="grid grid-cols-3 gap-3 rounded-md bg-slate-50 px-3 py-2 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Код</dt>
            <dd className="font-mono font-medium text-slate-900">{editing.code}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Төрөл</dt>
            <dd className="text-slate-900">{AccountTypeLabel[editing.type]}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Хэвийн үлдэгдэл</dt>
            <dd className="text-slate-900">
              {NORMAL_LABEL[editing.normalBalance]} · {editing.isGroup ? 'Бүлэг' : 'Дэд данс'}
            </dd>
          </div>
        </dl>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {!editing && (
          <Field label="Дансны төрөл" htmlFor="type" required>
            <Select id="type" {...register('type')}>
              {AccountType.options.map((t) => (
                <option key={t} value={t}>
                  {AccountTypeLabel[t]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label="Эцэг данс (бүлэг)"
          htmlFor="parentId"
          error={errors.parentId?.message}
          hint="Зөвхөн ижил төрлийн бүлэг данс"
          className={editing ? 'sm:col-span-2' : undefined}
        >
          <Select id="parentId" {...register('parentId')}>
            <option value="">— Үндсэн түвшин —</option>
            {parentOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {'  '.repeat(p.level)}
                {p.code} {p.name}
              </option>
            ))}
          </Select>
        </Field>
        {!editing && (
          <>
            <Field label="Дансны код" htmlFor="code" error={errors.code?.message} hint="Зөвхөн тоо, 3–10 оронтой" required>
              <Input id="code" inputMode="numeric" maxLength={10} invalid={!!errors.code} {...register('code')} />
            </Field>
            <Field label="Хэвийн үлдэгдэл" htmlFor="normalBalance" hint="Автомат: хөрөнгө, зардал — Дт; бусад — Кт">
              <Select id="normalBalance" {...register('normalBalance')}>
                <option value="">Автомат</option>
                <option value="debit">{NORMAL_LABEL.debit}</option>
                <option value="credit">{NORMAL_LABEL.credit}</option>
              </Select>
            </Field>
          </>
        )}
        <Field label="Дансны нэр" htmlFor="name" error={errors.name?.message} required className="sm:col-span-2">
          <Input id="name" invalid={!!errors.name} {...register('name')} />
        </Field>
        {canLedger && (
          <Field
            label="Тооцооны данс (авлага / өглөг)"
            htmlFor="partnerLedger"
            hint="Харилцагчаар нээлттэй тооцоо хөтөлнө"
            className="sm:col-span-2"
          >
            <Select id="partnerLedger" {...register('partnerLedger')}>
              <option value="">Үгүй</option>
              <option value="receivable">{PartnerLedgerLabel.receivable}</option>
              <option value="payable">{PartnerLedgerLabel.payable}</option>
            </Select>
          </Field>
        )}
        {canLedger && (
          <Field
            label="Валют"
            htmlFor="currency"
            hint="Валютын касс, харилцах, авлага, өглөг: гүйлгээ бүр валютын дүнтэй, үеийн эцэст ханшийн тэгшитгэл хийнэ. Гүйлгээтэй бол өөрчлөхгүй."
            className="sm:col-span-2"
          >
            <Select id="currency" {...register('currency')}>
              <option value="">Төгрөг (MNT)</option>
              {CurrencyCode.options.map((c) => (
                <option key={c} value={c}>
                  {c} — {CurrencyLabel[c]}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      {!editing && (
        <Checkbox label="Бүлэг данс (гүйлгээ бичихгүй, зөвхөн дэд дансаа нэгтгэнэ)" {...register('isGroup')} />
      )}
      <ErrorAlert error={error} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button onClick={onClose} disabled={pending}>
          Болих
        </Button>
        <Button type="submit" variant="primary" loading={pending}>
          {editing ? 'Хадгалах' : 'Нэмэх'}
        </Button>
      </div>
    </form>
  );
}
