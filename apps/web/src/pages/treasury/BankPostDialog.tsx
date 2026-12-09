import { useMemo, useState } from 'react';
import { formatMoney, type BankStatementLine } from '@sanhuu/shared';
import { useAccounts, useOpenItems, usePostBankLine, useTransactionTemplates } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Button, ErrorAlert, Field, Input, Modal, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { formatDate } from '@/lib/dates';

export function BankPostDialog({ line, onClose }: { line: BankStatementLine | null; onClose: () => void }) {
  return (
    <Modal open={!!line} onClose={onClose} title="Банкны гүйлгээ бүртгэх" size="lg">
      {line && <PostForm key={line.id} line={line} onClose={onClose} />}
    </Modal>
  );
}

function PostForm({ line, onClose }: { line: BankStatementLine; onClose: () => void }) {
  const toast = useToast();
  const sug = line.suggestion;
  const incoming = Number(line.amount) > 0;
  const accountsQ = useAccounts();
  const templatesQ = useTransactionTemplates();
  const post = usePostBankLine();
  const [counterAccountId, setCounterAccountId] = useState(sug?.counterAccount?.id ?? '');
  const [partnerId, setPartnerId] = useState(sug?.partner?.id ?? '');
  const [partnerLabel, setPartnerLabel] = useState(sug?.partner?.name ?? '');
  const [templateId, setTemplateId] = useState(sug?.templateId ?? '');
  const [description, setDescription] = useState(line.description);
  const [settleLineId, setSettleLineId] = useState(sug?.openItem?.lineId ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const accounts = accountsQ.data ?? [];
  const options = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const templates = useMemo(
    () => (templatesQ.data ?? []).filter((t) => t.isActive && t.direction === (incoming ? 'receipt' : 'payment')),
    [templatesQ.data, incoming],
  );

  const onTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setCounterAccountId(t.counterAccountId);
      setSettleLineId('');
    }
  };

  const submit = async () => {
    setFormError(null);
    if (!counterAccountId) return setFormError('Харьцсан данс сонгоно уу');
    if (!description.trim()) return setFormError('Гүйлгээний утга оруулна уу');
    if (settleLineId && !partnerId) return setFormError('Тулгахад харилцагч заавал сонгоно');
    try {
      await post.mutateAsync({
        id: line.id,
        input: { templateId: templateId || null, counterAccountId, partnerId: partnerId || null, description: description.trim(), settleLineId: settleLineId || null },
      });
      toast.success('Мөнгөн баримт үүсч батлагдлаа');
      onClose();
    } catch {
      /* post.error */
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-md bg-slate-50 px-3 py-2 text-sm">
        <span className="text-slate-500">{formatDate(line.date)} · </span>
        <b className={incoming ? 'text-green-700' : 'text-red-600'}>
          {incoming ? 'Орлого' : 'Зарлага'} {formatMoney(line.amount.replace('-', ''))}
        </b>
        {line.counterpartyName && <span className="text-slate-600"> · {line.counterpartyName}</span>}
        {sug && sug.confidence !== 'none' && <div className="mt-0.5 text-xs text-slate-500">Санал: {sug.reason}</div>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Харилцагч" htmlFor="bp-partner">
          <PartnerPicker
            id="bp-partner"
            value={partnerId}
            label={partnerLabel}
            onChange={(p) => {
              setPartnerId(p?.id ?? '');
              setPartnerLabel(p?.name ?? '');
              setSettleLineId('');
            }}
          />
        </Field>
        <Field label="Гүйлгээний загвар" htmlFor="bp-template" hint="Сонговол харьцсан дансыг бөглөнө">
          <Select id="bp-template" value={templateId} onChange={(e) => onTemplate(e.target.value)}>
            <option value="">— загваргүй —</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} — {t.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Харьцсан данс" htmlFor="bp-account" required>
        <AccountPicker id="bp-account" options={options} allAccounts={accounts} value={counterAccountId} onChange={setCounterAccountId} className="h-9" />
      </Field>
      <Field label="Гүйлгээний утга" htmlFor="bp-desc" required>
        <Input id="bp-desc" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {partnerId && (
        <OpenItemSelect
          partnerId={partnerId}
          incoming={incoming}
          value={settleLineId}
          onChange={(lineId, accountId) => {
            setSettleLineId(lineId);
            if (lineId && accountId) {
              setCounterAccountId(accountId);
              setTemplateId('');
            }
          }}
        />
      )}
      {formError && <ErrorAlert error={new Error(formError)} />}
      <ErrorAlert error={post.error} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button onClick={onClose} disabled={post.isPending}>
          Болих
        </Button>
        <Button variant="primary" loading={post.isPending} onClick={() => void submit()}>
          Бүртгэх
        </Button>
      </div>
    </div>
  );
}

function OpenItemSelect({
  partnerId,
  incoming,
  value,
  onChange,
}: {
  partnerId: string;
  incoming: boolean;
  value: string;
  onChange: (lineId: string, accountId: string | null) => void;
}) {
  const { data, isLoading } = useOpenItems({
    side: incoming ? 'receivable' : 'payable',
    partnerId,
    status: 'open',
    direction: 'increase',
    pageSize: 100,
  });
  const items = data?.items ?? [];
  return (
    <Field label="Тулгах нээлттэй мөр" htmlFor="bp-open" hint={incoming ? 'Авлагын нээлттэй мөр' : 'Өглөгийн нээлттэй мөр'}>
      <Select id="bp-open" value={value} disabled={isLoading} onChange={(e) => onChange(e.target.value, items.find((i) => i.lineId === e.target.value)?.accountId ?? null)}>
        <option value="">{isLoading ? 'Ачаалж байна…' : items.length === 0 ? '— нээлттэй мөр байхгүй —' : '— тулгахгүй —'}</option>
        {items.map((i) => (
          <option key={i.lineId} value={i.lineId}>
            {formatDate(i.date)} · {i.document?.number ?? i.entryNumber ?? ''} · үлдэгдэл {formatMoney(i.remaining)}
          </option>
        ))}
      </Select>
    </Field>
  );
}
