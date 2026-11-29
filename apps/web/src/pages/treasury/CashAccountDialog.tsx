import { useMemo } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CashBankKind, CashBankKindLabel, type Account, type CashBankAccount } from '@sanhuu/shared';
import { useSaveCashBankAccount } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Button, ErrorAlert, Field, Input, Modal, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { accountLabel, isPostableAccount } from '@/lib/account-tree';

const CashAccountForm = z.object({
  kind: CashBankKind,
  name: z.string().trim().min(2).max(200),
  accountId: z.string().min(1, 'ЕД-ийн данс сонгоно уу'),
  bankName: z.string().max(100),
  bankAccountNumber: z.string().max(50),
});
type CashAccountForm = z.infer<typeof CashAccountForm>;

export type CashAccountDialogState = { mode: 'create' } | { mode: 'edit'; account: CashBankAccount } | null;

export function CashAccountDialog({
  state,
  accounts,
  cashAccounts,
  onClose,
}: {
  state: CashAccountDialogState;
  accounts: Account[];
  cashAccounts: CashBankAccount[];
  onClose: () => void;
}) {
  return (
    <Modal open={!!state} onClose={onClose} title={state?.mode === 'edit' ? 'Касс / харилцах засах' : 'Касс / харилцах нэмэх'}>
      {state && (
        <CashAccountFormBody
          key={state.mode === 'edit' ? state.account.id : 'new'}
          state={state}
          accounts={accounts}
          cashAccounts={cashAccounts}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function CashAccountFormBody({
  state,
  accounts,
  cashAccounts,
  onClose,
}: {
  state: NonNullable<CashAccountDialogState>;
  accounts: Account[];
  cashAccounts: CashBankAccount[];
  onClose: () => void;
}) {
  const toast = useToast();
  const save = useSaveCashBankAccount();
  const editing = state.mode === 'edit' ? state.account : null;

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<CashAccountForm>({
    resolver: zodResolver(CashAccountForm),
    defaultValues: editing
      ? {
          kind: editing.kind,
          name: editing.name,
          accountId: editing.accountId,
          bankName: editing.bankName ?? '',
          bankAccountNumber: editing.bankAccountNumber ?? '',
        }
      : { kind: 'cash', name: '', accountId: '', bankName: '', bankAccountNumber: '' },
  });
  const kind = useWatch({ control, name: 'kind' });

  // ЕД-ийн идэвхтэй, бүлэг биш хөрөнгийн данс; өөр касс/харилцахад холбогдоогүй
  const options = useMemo(() => {
    const linked = new Set(cashAccounts.map((c) => c.accountId));
    return accounts.filter((a) => isPostableAccount(a) && a.type === 'asset' && !linked.has(a.id));
  }, [accounts, cashAccounts]);

  const onSubmit = handleSubmit(async (v) => {
    const bank = v.kind === 'bank';
    try {
      if (editing) {
        await save.mutateAsync({
          id: editing.id,
          update: {
            name: v.name.trim(),
            ...(bank ? { bankName: v.bankName.trim() || null, bankAccountNumber: v.bankAccountNumber.trim() || null } : {}),
          },
        });
        toast.success(`${v.name.trim()} шинэчлэгдлээ`);
      } else {
        await save.mutateAsync({
          create: {
            kind: v.kind,
            name: v.name.trim(),
            accountId: v.accountId,
            bankName: bank ? v.bankName.trim() || null : null,
            bankAccountNumber: bank ? v.bankAccountNumber.trim() || null : null,
          },
        });
        toast.success(`${v.name.trim()} нэмэгдлээ`);
      }
      onClose();
    } catch {
      /* save.error */
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <Field label="Төрөл" htmlFor="cba-kind" required>
          {editing ? (
            <div className="flex h-9 items-center text-sm text-slate-900">{CashBankKindLabel[editing.kind]}</div>
          ) : (
            <Select id="cba-kind" {...register('kind')}>
              {CashBankKind.options.map((k) => (
                <option key={k} value={k}>
                  {CashBankKindLabel[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Нэр" htmlFor="cba-name" error={errors.name?.message} required>
          <Input
            id="cba-name"
            maxLength={200}
            placeholder={kind === 'cash' ? 'Жишээ: Үндсэн касс' : 'Жишээ: Хаан банк — харилцах'}
            invalid={!!errors.name}
            {...register('name')}
          />
        </Field>
      </div>
      <Field
        label="Ерөнхий дэвтрийн данс"
        htmlFor="cba-account"
        error={errors.accountId?.message}
        required
        hint={editing ? 'Холбосон дансыг өөрчлөх боломжгүй' : 'Идэвхтэй, бүлэг биш хөрөнгийн данс (нэг данс = нэг касс/харилцах)'}
      >
        {editing ? (
          <div className="flex h-9 items-center font-mono text-sm text-slate-900">
            {accountLabel({ code: editing.accountCode, name: editing.accountName })}
          </div>
        ) : (
          <Controller
            control={control}
            name="accountId"
            render={({ field }) => (
              <AccountPicker
                id="cba-account"
                options={options}
                allAccounts={accounts}
                value={field.value}
                onChange={field.onChange}
                invalid={!!errors.accountId}
                className="h-9"
              />
            )}
          />
        )}
      </Field>
      {kind === 'bank' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Банкны нэр" htmlFor="cba-bank" error={errors.bankName?.message}>
            <Input id="cba-bank" maxLength={100} placeholder="Хаан банк" {...register('bankName')} />
          </Field>
          <Field label="Дансны дугаар" htmlFor="cba-number" error={errors.bankAccountNumber?.message}>
            <Input id="cba-number" maxLength={50} inputMode="numeric" className="font-mono" {...register('bankAccountNumber')} />
          </Field>
        </div>
      )}
      <ErrorAlert error={save.error} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button onClick={onClose} disabled={save.isPending}>
          Болих
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {editing ? 'Хадгалах' : 'Нэмэх'}
        </Button>
      </div>
    </form>
  );
}
