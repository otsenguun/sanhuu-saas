import { useMemo, useState } from 'react';
import { ListFilter, Pencil, Plus, Trash2 } from 'lucide-react';
import type { BankRule } from '@sanhuu/shared';
import {
  useAccounts,
  useBankRules,
  useCurrentCompany,
  useDeleteBankRule,
  useSaveBankRule,
  useTransactionTemplates,
} from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader, Select, Switch } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { cn } from '@/lib/cn';
import { NO_TREASURY_WRITE, canWriteTreasury } from '@/lib/permissions';

const DIRECTION_LABEL = { in: 'Орлого', out: 'Зарлага', any: 'Аль нь ч' } as const;
type DialogState = { mode: 'create' } | { mode: 'edit'; rule: BankRule } | null;

export function BankRulesPage() {
  const { data: rules, isLoading, error, refetch } = useBankRules();
  const templatesQ = useTransactionTemplates();
  const { company } = useCurrentCompany();
  const canEdit = canWriteTreasury(company?.role);
  const save = useSaveBankRule();
  const del = useDeleteBankRule();
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [toDelete, setToDelete] = useState<BankRule | null>(null);

  const templateLabel = (id: string | null) => {
    const t = templatesQ.data?.find((x) => x.id === id);
    return t ? `${t.code} — ${t.name}` : null;
  };

  const toggle = async (r: BankRule, isActive: boolean) => {
    try {
      await save.mutateAsync({
        id: r.id,
        input: {
          keyword: r.keyword,
          direction: r.direction,
          templateId: r.templateId,
          counterAccountId: r.counterAccount?.id ?? null,
          partnerId: r.partner?.id ?? null,
          priority: r.priority,
          isActive,
        },
      });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Банкны дүрэм"
        subtitle="Гүйлгээний утга, харьцсан нэрэнд түлхүүр үг агуулагдвал загвар/данс санал болгоно. Priority бага нь эхэлж шалгагдана."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} disabled={!canEdit} title={canEdit ? undefined : NO_TREASURY_WRITE} onClick={() => setDialog({ mode: 'create' })}>
            Шинэ дүрэм
          </Button>
        }
      />
      <Card>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !rules || rules.length === 0 ? (
          <EmptyState title="Дүрэм байхгүй" icon={<ListFilter className="size-8" />} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-20 px-3 py-2 text-right">Priority</th>
                  <th className="px-3 py-2">Түлхүүр үг</th>
                  <th className="w-28 px-3 py-2">Чиглэл</th>
                  <th className="px-3 py-2">Загвар / данс</th>
                  <th className="w-48 px-3 py-2">Харилцагч</th>
                  <th className="w-20 px-3 py-2 text-center">Идэвхтэй</th>
                  <th className="w-24 px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rules.map((r) => (
                  <tr key={r.id} className={cn('hover:bg-slate-50', !r.isActive && 'text-slate-400')}>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.priority}</td>
                    <td className="px-3 py-1.5 font-medium">{r.keyword}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={r.direction === 'in' ? 'green' : r.direction === 'out' ? 'red' : 'gray'}>{DIRECTION_LABEL[r.direction]}</Badge>
                    </td>
                    <td className="px-3 py-1.5">
                      {templateLabel(r.templateId)}
                      {r.counterAccount && (
                        <div>
                          <span className="font-mono text-xs">{r.counterAccount.code}</span> {r.counterAccount.name}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5">{r.partner?.name ?? <span className="text-slate-400">—</span>}</td>
                    <td className="px-3 py-1.5 text-center">
                      <Switch checked={r.isActive} disabled={!canEdit} onChange={(v) => void toggle(r, v)} label={r.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} disabled={!canEdit} aria-label={`${r.keyword} засах`} title="Засах" onClick={() => setDialog({ mode: 'edit', rule: r })} />
                      <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} disabled={!canEdit} aria-label={`${r.keyword} устгах`} title="Устгах" onClick={() => setToDelete(r)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={!!dialog} onClose={() => setDialog(null)} title={dialog?.mode === 'edit' ? 'Дүрэм засах' : 'Шинэ дүрэм'}>
        {dialog && <RuleForm key={dialog.mode === 'edit' ? dialog.rule.id : 'new'} rule={dialog.mode === 'edit' ? dialog.rule : null} onClose={() => setDialog(null)} />}
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        title="Дүрэм устгах"
        confirmLabel="Устгах"
        tone="danger"
        loading={del.isPending}
        onClose={() => setToDelete(null)}
        error={del.error}
        onConfirm={async () => {
          if (!toDelete) return;
          try {
            await del.mutateAsync(toDelete.id);
            toast.success('Дүрэм устгагдлаа');
            setToDelete(null);
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      >
        «{toDelete?.keyword}» дүрмийг устгах уу?
      </ConfirmDialog>
    </div>
  );
}

function RuleForm({ rule, onClose }: { rule: BankRule | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveBankRule();
  const accountsQ = useAccounts();
  const templatesQ = useTransactionTemplates();
  const accounts = accountsQ.data ?? [];
  const options = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const [keyword, setKeyword] = useState(rule?.keyword ?? '');
  const [direction, setDirection] = useState<'in' | 'out' | 'any'>(rule?.direction ?? 'any');
  const [templateId, setTemplateId] = useState(rule?.templateId ?? '');
  const [accountId, setAccountId] = useState(rule?.counterAccount?.id ?? '');
  const [partnerId, setPartnerId] = useState(rule?.partner?.id ?? '');
  const [partnerLabel, setPartnerLabel] = useState(rule?.partner?.name ?? '');
  const [priority, setPriority] = useState(String(rule?.priority ?? 100));
  const [isActive, setIsActive] = useState(rule?.isActive ?? true);
  const [formError, setFormError] = useState<string | null>(null);

  const templates = (templatesQ.data ?? []).filter((t) => t.isActive && (direction === 'any' || t.direction === (direction === 'in' ? 'receipt' : 'payment')));

  const submit = async () => {
    setFormError(null);
    const p = Number(priority);
    if (keyword.trim().length < 2) return setFormError('Түлхүүр үг дор хаяж 2 тэмдэгт байна');
    if (!templateId && !accountId) return setFormError('Загвар эсвэл данс сонгоно уу');
    if (!Number.isInteger(p) || p < 0 || p > 1000) return setFormError('Priority 0–1000 бүхэл тоо байна');
    try {
      await save.mutateAsync({
        id: rule?.id,
        input: { keyword: keyword.trim(), direction, templateId: templateId || null, counterAccountId: accountId || null, partnerId: partnerId || null, priority: p, isActive },
      });
      toast.success(rule ? 'Дүрэм шинэчлэгдлээ' : 'Дүрэм нэмэгдлээ');
      onClose();
    } catch {
      /* save.error */
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <Field label="Түлхүүр үг" htmlFor="br-kw" required hint="Жижиг, том үсэг ялгахгүй">
          <Input id="br-kw" maxLength={100} value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        </Field>
        <Field label="Чиглэл" htmlFor="br-dir">
          <Select id="br-dir" value={direction} onChange={(e) => setDirection(e.target.value as 'in' | 'out' | 'any')}>
            <option value="any">Аль нь ч</option>
            <option value="in">Орлого</option>
            <option value="out">Зарлага</option>
          </Select>
        </Field>
      </div>
      <Field label="Гүйлгээний загвар" htmlFor="br-tpl">
        <Select id="br-tpl" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
          <option value="">— загваргүй —</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.code} — {t.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Харьцсан данс" htmlFor="br-acc" hint="Загвар сонгоогүй бол заавал">
        <AccountPicker id="br-acc" options={options} allAccounts={accounts} value={accountId} onChange={setAccountId} className="h-9" />
      </Field>
      <Field label="Харилцагч" htmlFor="br-partner">
        <PartnerPicker
          id="br-partner"
          value={partnerId}
          label={partnerLabel}
          onChange={(p) => {
            setPartnerId(p?.id ?? '');
            setPartnerLabel(p?.name ?? '');
          }}
        />
      </Field>
      <div className="flex items-end justify-between gap-4">
        <Field label="Priority" htmlFor="br-prio" hint="Бага нь эхэлж шалгагдана">
          <Input id="br-prio" type="number" min={0} max={1000} className="w-28" value={priority} onChange={(e) => setPriority(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
          Идэвхтэй
          <Switch checked={isActive} onChange={setIsActive} label="Идэвхтэй эсэх" />
        </label>
      </div>
      {formError && <ErrorAlert error={new Error(formError)} />}
      <ErrorAlert error={save.error} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button onClick={onClose} disabled={save.isPending}>
          Болих
        </Button>
        <Button variant="primary" loading={save.isPending} onClick={() => void submit()}>
          {rule ? 'Хадгалах' : 'Нэмэх'}
        </Button>
      </div>
    </div>
  );
}
