import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FileStack, Pencil, Plus } from 'lucide-react';
import {
  CashDocType,
  CashDocTypeLabel,
  CreateTransactionTemplateInput,
  type Account,
  type TransactionTemplate,
} from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useSaveTransactionTemplate, useTransactionTemplates } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { CashDocTypeBadge } from '@/components/treasury';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorAlert,
  Field,
  Input,
  Modal,
  PageHeader,
  PageLoader,
  Select,
  Switch,
} from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { cn } from '@/lib/cn';
import { NO_TREASURY_WRITE, canWriteTreasury } from '@/lib/permissions';

type DialogState = { mode: 'create' } | { mode: 'edit'; template: TransactionTemplate } | null;

export function TemplatesPage() {
  const { data: templates, isLoading, error, refetch, isFetching } = useTransactionTemplates();
  const accountsQ = useAccounts();
  const { company } = useCurrentCompany();
  const canEdit = canWriteTreasury(company?.role);
  const save = useSaveTransactionTemplate();
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [direction, setDirection] = useState<CashDocType | ''>('');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const rows = useMemo(() => (templates ?? []).filter((t) => !direction || t.direction === direction), [templates, direction]);

  const setActive = async (t: TransactionTemplate, isActive: boolean) => {
    setTogglingId(t.id);
    try {
      await save.mutateAsync({ id: t.id, update: { isActive } });
      toast.success(`${t.code} ${isActive ? 'идэвхжлээ' : 'идэвхгүй боллоо'}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Гүйлгээний загвар"
        subtitle="Мөнгөн баримт бичихэд харьцсан дансыг автоматаар бөглөнө"
        actions={
          <Button
            variant="primary"
            icon={<Plus className="size-4" />}
            disabled={!canEdit}
            title={canEdit ? undefined : NO_TREASURY_WRITE}
            onClick={() => setDialog({ mode: 'create' })}
          >
            Шинэ загвар
          </Button>
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Чиглэл</span>
            <Select value={direction} onChange={(e) => setDirection(e.target.value as CashDocType | '')} className="w-40">
              <option value="">Бүгд</option>
              {CashDocType.options.map((d) => (
                <option key={d} value={d}>
                  {CashDocTypeLabel[d]}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Загвар олдсонгүй" icon={<FileStack className="size-8" />} />
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-20 px-3 py-2">Код</th>
                  <th className="px-3 py-2">Нэр</th>
                  <th className="w-28 px-3 py-2">Чиглэл</th>
                  <th className="px-3 py-2">Харьцсан данс</th>
                  <th className="w-36 px-3 py-2">Харилцагч</th>
                  <th className="w-20 px-3 py-2 text-center">Идэвхтэй</th>
                  <th className="w-12 px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((t) => (
                  <tr key={t.id} className={cn('hover:bg-slate-50', !t.isActive && 'text-slate-400')}>
                    <td className="px-3 py-1.5 font-mono text-xs">{t.code}</td>
                    <td className="px-3 py-1.5 font-medium">{t.name}</td>
                    <td className="px-3 py-1.5">
                      <CashDocTypeBadge type={t.direction} />
                    </td>
                    <td className="px-3 py-1.5">
                      <span className="font-mono text-xs">{t.counterAccountCode}</span>{' '}
                      <span className="text-slate-600">{t.counterAccountName}</span>
                    </td>
                    <td className="px-3 py-1.5">{t.requiresPartner ? <Badge tone="amber">Заавал</Badge> : <span className="text-slate-400">—</span>}</td>
                    <td className="px-3 py-1.5 text-center">
                      <Switch
                        checked={t.isActive}
                        disabled={!canEdit || togglingId === t.id}
                        onChange={(v) => void setActive(t, v)}
                        label={t.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Pencil className="size-3.5" />}
                        disabled={!canEdit}
                        onClick={() => setDialog({ mode: 'edit', template: t })}
                        aria-label={`${t.code} засах`}
                        title="Засах"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={!!dialog} onClose={() => setDialog(null)} title={dialog?.mode === 'edit' ? 'Загвар засах' : 'Шинэ загвар'}>
        {dialog && (
          <TemplateForm
            key={dialog.mode === 'edit' ? dialog.template.id : 'new'}
            state={dialog}
            accounts={accountsQ.data ?? []}
            existingCodes={(templates ?? []).map((t) => t.code)}
            onClose={() => setDialog(null)}
          />
        )}
      </Modal>
    </div>
  );
}

const TemplateFormSchema = z.object({
  code: CreateTransactionTemplateInput.shape.code,
  name: CreateTransactionTemplateInput.shape.name,
  direction: CashDocType,
  counterAccountId: z.string().min(1, 'Харьцсан данс сонгоно уу'),
  requiresPartner: z.boolean(),
});
type TemplateFormValues = z.infer<typeof TemplateFormSchema>;

function TemplateForm({
  state,
  accounts,
  existingCodes,
  onClose,
}: {
  state: NonNullable<DialogState>;
  accounts: Account[];
  existingCodes: string[];
  onClose: () => void;
}) {
  const toast = useToast();
  const save = useSaveTransactionTemplate();
  const editing = state.mode === 'edit' ? state.template : null;
  const options = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = useForm<TemplateFormValues>({
    resolver: zodResolver(TemplateFormSchema),
    defaultValues: editing
      ? {
          code: editing.code,
          name: editing.name,
          direction: editing.direction,
          counterAccountId: editing.counterAccountId,
          requiresPartner: editing.requiresPartner,
        }
      : { code: '', name: '', direction: 'receipt', counterAccountId: '', requiresPartner: false },
  });

  const onSubmit = handleSubmit(async (v) => {
    try {
      if (editing) {
        await save.mutateAsync({
          id: editing.id,
          update: { name: v.name.trim(), counterAccountId: v.counterAccountId, requiresPartner: v.requiresPartner },
        });
        toast.success(`${editing.code} загвар шинэчлэгдлээ`);
      } else {
        const code = v.code.trim();
        if (existingCodes.includes(code)) {
          setError('code', { message: 'Ийм кодтой загвар бүртгэлтэй байна' });
          return;
        }
        await save.mutateAsync({
          create: { code, name: v.name.trim(), direction: v.direction, counterAccountId: v.counterAccountId, requiresPartner: v.requiresPartner },
        });
        toast.success(`${code} загвар нэмэгдлээ`);
      }
      onClose();
    } catch {
      /* save.error */
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[8rem_10rem_1fr]">
        <Field label="Код" htmlFor="tpl-code" error={errors.code?.message} required>
          {editing ? (
            <div className="flex h-9 items-center font-mono text-sm">{editing.code}</div>
          ) : (
            <Input id="tpl-code" maxLength={20} invalid={!!errors.code} {...register('code')} />
          )}
        </Field>
        <Field label="Чиглэл" htmlFor="tpl-direction" required>
          {editing ? (
            <div className="flex h-9 items-center">
              <CashDocTypeBadge type={editing.direction} />
            </div>
          ) : (
            <Select id="tpl-direction" {...register('direction')}>
              {CashDocType.options.map((d) => (
                <option key={d} value={d}>
                  {CashDocTypeLabel[d]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Нэр" htmlFor="tpl-name" error={errors.name?.message} required>
          <Input id="tpl-name" maxLength={200} invalid={!!errors.name} {...register('name')} />
        </Field>
      </div>
      <Field
        label="Харьцсан данс"
        htmlFor="tpl-account"
        error={errors.counterAccountId?.message}
        required
        hint="Орлогод — кредит, зарлагад — дебит талд бичигдэнэ"
      >
        <Controller
          control={control}
          name="counterAccountId"
          render={({ field }) => (
            <AccountPicker
              id="tpl-account"
              options={options}
              allAccounts={accounts}
              value={field.value}
              onChange={field.onChange}
              invalid={!!errors.counterAccountId}
              className="h-9"
            />
          )}
        />
      </Field>
      <Checkbox label="Харилцагч заавал сонгоно (авлага, өглөгийн гүйлгээ)" {...register('requiresPartner')} />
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
