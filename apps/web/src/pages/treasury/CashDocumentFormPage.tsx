import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Save, Send } from 'lucide-react';
import Decimal from 'decimal.js';
import {
  CashDocType,
  CashDocTypeLabel,
  CashDocumentInput,
  formatMoney,
  type Account,
  type CashBankAccount,
  type CashDocument,
  type TransactionTemplate,
} from '@sanhuu/shared';
import {
  useAccounts,
  useCashBankAccounts,
  useCashDocument,
  usePeriods,
  usePostCashDocument,
  useSaveCashDocument,
  useTransactionTemplates,
  useEffectiveRate,
} from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, InfoAlert, Input, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { accountLabel, isPostableAccount } from '@/lib/account-tree';
import {
  applyTemplate,
  cashAccountLabel,
  changeDocType,
  draftFromDocument,
  isPartnerRequired,
  mntFromCurrency,
  templatesForType,
  toCashDocumentInput,
  validateCashDocDraft,
  type CashDocDraft,
} from '@/lib/cash-document-form';
import { cn } from '@/lib/cn';
import { currentYear, isValidIsoDate, monthName, today } from '@/lib/dates';
import { moneyFieldClass } from '@/lib/form-styles';
import { parseMoneyInput } from '@/lib/money-input';

/** Хуудас: /treasury/documents/new?type=receipt&accountId=… эсвэл /treasury/documents/:id/edit */
export function CashDocumentFormPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const docQ = useCashDocument(id);
  const accountsQ = useAccounts();
  const cashQ = useCashBankAccounts();
  const templatesQ = useTransactionTemplates();

  const loading = accountsQ.isLoading || cashQ.isLoading || templatesQ.isLoading || (id && docQ.isLoading);
  if (loading) return <PageLoader />;
  const err = accountsQ.error ?? cashQ.error ?? templatesQ.error ?? (id ? docQ.error : null);
  if (err) return <ErrorAlert error={err} />;

  const doc = id ? (docQ.data ?? null) : null;
  if (doc && doc.status !== 'draft') {
    return (
      <div className="max-w-2xl space-y-3">
        <InfoAlert tone="amber">Батлагдсан эсвэл цуцлагдсан баримтыг засах боломжгүй.</InfoAlert>
        <LinkButton to={`/treasury/documents/${doc.id}`} icon={<ArrowLeft className="size-4" />}>
          Баримт руу буцах
        </LinkButton>
      </div>
    );
  }

  const cashAccounts = cashQ.data ?? [];
  if (!doc && cashAccounts.filter((a) => a.isActive).length === 0) {
    return (
      <div className="max-w-2xl space-y-3">
        <InfoAlert tone="amber">Идэвхтэй касс, харилцах данс бүртгэгдээгүй байна. Эхлээд данс бүртгэнэ үү.</InfoAlert>
        <LinkButton to="/treasury/accounts" variant="primary">
          Касс, харилцах руу
        </LinkButton>
      </div>
    );
  }

  const typeParam = params.get('type');
  const accountParam = params.get('accountId');
  const defaultType: CashDocType = CashDocType.safeParse(typeParam).success ? (typeParam as CashDocType) : 'receipt';
  const defaultAccount =
    cashAccounts.find((a) => a.id === accountParam && a.isActive)?.id ?? cashAccounts.find((a) => a.isActive)?.id ?? '';

  return (
    <CashDocumentForm
      key={doc?.id ?? 'new'}
      doc={doc}
      initial={draftFromDocument(doc, { type: defaultType, cashBankAccountId: defaultAccount, date: today() })}
      accounts={accountsQ.data ?? []}
      cashAccounts={cashAccounts}
      templates={templatesQ.data ?? []}
    />
  );
}

function CashDocumentForm({
  doc,
  initial,
  accounts,
  cashAccounts,
  templates,
}: {
  doc: CashDocument | null;
  initial: CashDocDraft;
  accounts: Account[];
  cashAccounts: CashBankAccount[];
  templates: TransactionTemplate[];
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const saveMutation = useSaveCashDocument();
  const postMutation = usePostCashDocument();
  const [draft, setDraft] = useState<CashDocDraft>(initial);
  const [initialSnapshot] = useState(() => JSON.stringify(initial));
  const [showErrors, setShowErrors] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const allowLeave = useRef(false);

  const set = (patch: Partial<CashDocDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const cashAcc = cashAccounts.find((a) => a.id === draft.cashBankAccountId);
  const selectableCash = cashAccounts.filter((a) => a.isActive || a.id === draft.cashBankAccountId);
  const typeTemplates = useMemo(() => templatesForType(templates, draft.type, draft.templateId), [templates, draft.type, draft.templateId]);
  const template = templates.find((t) => t.id === draft.templateId);
  const partnerRequired = isPartnerRequired(draft, templates);
  const counterOptions = useMemo(
    () => accounts.filter((a) => isPostableAccount(a) && a.id !== cashAcc?.accountId),
    [accounts, cashAcc?.accountId],
  );
  const counter = accounts.find((a) => a.id === draft.counterAccountId);
  // Iteration 11: валютын касс/харилцах — төгрөгийн дүн = валютын дүн × ханш; ханш оруулаагүй бол бүртгэлийн ханш
  const currency = cashAcc?.currency ?? null;
  const effRate = useEffectiveRate(currency, draft.date);
  const fxDraft = currency && !draft.rate && effRate.data ? { ...draft, rate: effRate.data.rate } : draft;
  const errors = validateCashDocDraft(fxDraft, { templates, accounts, cashAccounts });
  const valid = Object.keys(errors).length === 0;
  const err = (k: keyof CashDocDraft) => (showErrors ? errors[k] : undefined);
  const amount = currency ? mntFromCurrency(fxDraft.amountCurrency, fxDraft.rate) : parseMoneyInput(draft.amount);
  const pending = saveMutation.isPending || postMutation.isPending;

  // Хаагдсан / үүсээгүй тайлант үе
  const year = isValidIsoDate(draft.date) ? Number(draft.date.slice(0, 4)) : currentYear();
  const periodsQ = usePeriods(year);
  const period = isValidIsoDate(draft.date) ? periodsQ.data?.find((p) => p.startDate <= draft.date && draft.date <= p.endDate) : undefined;
  const periodMissing = isValidIsoDate(draft.date) && periodsQ.isSuccess && !period;
  const overBalance = draft.type === 'payment' && cashAcc && amount.gt(0) && amount.gt(new Decimal(cashAcc.balance));

  const dirty = JSON.stringify(draft) !== initialSnapshot;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const submit = async (andPost: boolean) => {
    setShowErrors(true);
    setSubmitError(null);
    if (!valid) {
      setConfirmPost(false);
      return;
    }
    const parsed = CashDocumentInput.safeParse(toCashDocumentInput(fxDraft, currency));
    if (!parsed.success) {
      setSubmitError([...new Set(parsed.error.issues.map((i) => i.message))].join('\n'));
      setConfirmPost(false);
      return;
    }
    let saved: CashDocument;
    try {
      saved = await saveMutation.mutateAsync({ id: doc?.id, input: parsed.data });
    } catch (e) {
      setSubmitError(e);
      setConfirmPost(false);
      return;
    }
    allowLeave.current = true;
    if (andPost) {
      try {
        const posted = await postMutation.mutateAsync(saved.id);
        toast.success(`Баримт батлагдлаа: ${posted.number ?? ''} (журнал ${posted.journalEntryNumber ?? ''})`);
      } catch (e) {
        toast.error(`Ноорог хадгалагдсан боловч батлах үед алдаа гарлаа:\n${errorMessage(e)}`);
      }
    } else {
      toast.success(doc ? 'Ноорог шинэчлэгдлээ' : 'Ноорог хадгалагдлаа');
    }
    setConfirmPost(false);
    navigate(`/treasury/documents/${saved.id}`, { replace: !doc });
  };

  const receipt = draft.type === 'receipt';
  const cashLabel = cashAcc ? accountLabel({ code: cashAcc.accountCode, name: cashAcc.accountName }) : '—';
  const counterLabel = counter ? accountLabel(counter) : '—';

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={doc ? 'Ноорог баримт засах' : `Шинэ ${CashDocTypeLabel[draft.type].toLowerCase()}ын баримт`}
        subtitle="Хадгалахад ноорог үүснэ. Батлахад дугаар олгогдож, журналын бичилт автоматаар үүснэ."
        back={
          <Link
            to={doc ? `/treasury/documents/${doc.id}` : '/treasury/documents'}
            className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="size-3.5" /> {doc ? 'Баримт руу буцах' : 'Мөнгөн баримтын жагсаалт'}
          </Link>
        }
      />

      <Card className="p-4">
        <div className="grid gap-4 md:grid-cols-[auto_1fr_10rem]">
          <Field label="Төрөл" required>
            <div className="inline-flex h-9 rounded-md border border-slate-300 bg-white p-0.5" role="radiogroup" aria-label="Баримтын төрөл">
              {CashDocType.options.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={draft.type === t}
                  onClick={() => setDraft((d) => changeDocType(d, t, templates))}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded px-3 text-sm font-medium',
                    draft.type === t
                      ? t === 'receipt'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-red-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100',
                  )}
                >
                  {t === 'receipt' ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                  {CashDocTypeLabel[t]}
                </button>
              ))}
            </div>
          </Field>
          <Field
            label="Касс / харилцах"
            htmlFor="doc-cash"
            required
            error={err('cashBankAccountId')}
            hint={cashAcc ? `Өнөөдрийн үлдэгдэл: ${formatMoney(cashAcc.balance)}` : undefined}
          >
            <Select
              id="doc-cash"
              value={draft.cashBankAccountId}
              invalid={!!err('cashBankAccountId')}
              onChange={(e) => set({ cashBankAccountId: e.target.value })}
            >
              <option value="">— Сонгох —</option>
              {selectableCash.map((a) => (
                <option key={a.id} value={a.id}>
                  {cashAccountLabel(a)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Огноо" htmlFor="doc-date" required error={err('date')}>
            <Input id="doc-date" type="date" value={draft.date} invalid={!!err('date')} onChange={(e) => set({ date: e.target.value })} />
          </Field>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Field
            label="Гүйлгээний загвар"
            htmlFor="doc-template"
            error={err('templateId')}
            hint={template?.requiresPartner ? 'Энэ загварт харилцагч заавал' : 'Сонговол харьцсан дансыг бөглөнө'}
          >
            <Select
              id="doc-template"
              value={draft.templateId}
              invalid={!!err('templateId')}
              onChange={(e) => {
                const next = templates.find((t) => t.id === e.target.value) ?? null;
                setDraft((d) => applyTemplate(d, next, template));
              }}
            >
              <option value="">— Загваргүй —</option>
              {typeTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} · {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Харьцсан данс"
            htmlFor="doc-counter"
            required
            error={err('counterAccountId')}
            hint={receipt ? 'Кредит талд бичигдэнэ' : 'Дебит талд бичигдэнэ'}
          >
            <AccountPicker
              id="doc-counter"
              options={counterOptions}
              allAccounts={accounts}
              value={draft.counterAccountId}
              onChange={(counterAccountId) => set({ counterAccountId })}
              invalid={!!err('counterAccountId')}
              className="h-9"
            />
          </Field>
          <Field label="Харилцагч" htmlFor="doc-partner" required={partnerRequired} error={err('partnerId')}>
            <PartnerPicker
              id="doc-partner"
              value={draft.partnerId}
              label={draft.partnerName || null}
              onChange={(p) => set({ partnerId: p?.id ?? '', partnerName: p?.name ?? '' })}
              invalid={!!err('partnerId')}
              placeholder={partnerRequired ? 'Харилцагч сонгоно уу…' : 'Сонголттой — нэр, регистрээр хайх…'}
            />
          </Field>
          {currency ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={`Дүн (${currency})`} htmlFor="doc-amount-cur" required error={err('amountCurrency')}>
                <MoneyInput
                  id="doc-amount-cur"
                  value={draft.amountCurrency}
                  onValueChange={(amountCurrency) => set({ amountCurrency })}
                  placeholder="0.00"
                  invalid={!!err('amountCurrency')}
                  className={moneyFieldClass(!!err('amountCurrency'), 'text-base font-semibold')}
                />
              </Field>
              <Field
                label="Ханш (₮)"
                htmlFor="doc-rate"
                required
                error={err('rate')}
                hint={
                  effRate.data
                    ? `Бүртгэлийн ханш: ${Number(effRate.data.rate).toLocaleString('mn-MN')} (${effRate.data.rateDate})`
                    : effRate.isError
                      ? 'Энэ өдрийн ханш бүртгэгдээгүй — гараар оруулна уу'
                      : undefined
                }
              >
                <Input
                  id="doc-rate"
                  inputMode="decimal"
                  value={fxDraft.rate}
                  onChange={(e) => set({ rate: e.target.value.trim() })}
                  invalid={!!err('rate')}
                  className="text-right tabular-nums"
                />
              </Field>
              <Field label="Дүн (₮)" htmlFor="doc-amount-mnt">
                <div id="doc-amount-mnt" className="flex h-9 items-center justify-end rounded-md bg-slate-50 px-3 text-base font-semibold tabular-nums">
                  {formatMoney(amount)}
                </div>
              </Field>
            </div>
          ) : (
          <Field
            label="Дүн"
            htmlFor="doc-amount"
            required
            error={err('amount')}
            hint={
              overBalance && cashAcc.kind === 'cash'
                ? `Кассын үлдэгдэл (${formatMoney(cashAcc.balance)}) хүрэлцэхгүй — батлах үед татгалзана`
                : undefined
            }
          >
            <MoneyInput
              id="doc-amount"
              value={draft.amount}
              onValueChange={(amount) => set({ amount })}
              placeholder="0.00"
              invalid={!!err('amount')}
              className={moneyFieldClass(!!err('amount'), 'text-base font-semibold')}
            />
          </Field>
          )}
          <Field label="Гүйлгээний утга" htmlFor="doc-description" required error={err('description')}>
            <Input
              id="doc-description"
              value={draft.description}
              maxLength={500}
              invalid={!!err('description')}
              placeholder="Жишээ: Бараа бэлнээр борлуулсан"
              onChange={(e) => set({ description: e.target.value })}
            />
          </Field>
          <Field
            label={receipt ? 'Тушаасан хүний нэр' : 'Хүлээн авсан хүний нэр'}
            htmlFor="doc-person"
            error={err('personName')}
            hint="Кассын ордерт хэвлэгдэнэ"
          >
            <Input id="doc-person" value={draft.personName} maxLength={200} onChange={(e) => set({ personName: e.target.value })} />
          </Field>
        </div>

        {overBalance && cashAcc.kind === 'bank' && (
          <InfoAlert tone="amber" className="mt-4">
            <b>Харилцахын үлдэгдэл хасах болно.</b> Өнөөдрийн үлдэгдэл {formatMoney(cashAcc.balance)}, зарлагын дараа{' '}
            {formatMoney(new Decimal(cashAcc.balance).minus(amount))}. Харилцах дансанд овердрафт зөвшөөрөгдөнө — батлах боломжтой.
          </InfoAlert>
        )}
        {period?.status === 'closed' && (
          <InfoAlert tone="amber" className="mt-4">
            Энэ огноо хаагдсан тайлант үед ({period.year} оны {monthName(period.month).toLowerCase()}) хамаарна. Ноорог хадгалж болно, гэхдээ
            батлах боломжгүй.
          </InfoAlert>
        )}
        {periodMissing && (
          <InfoAlert tone="amber" className="mt-4">
            Энэ огноонд тайлант үе бүртгэгдээгүй байна. Батлахын өмнө «Тайлант үе» хэсгээс шинэ жил нээнэ үү.
          </InfoAlert>
        )}

        <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <div className="mb-1 text-xs font-medium text-slate-500">Батлахад үүсэх журналын бичилт</div>
          <div className="grid grid-cols-[3rem_1fr_auto] gap-x-3 gap-y-0.5 tabular-nums">
            <span className="text-slate-500">Дт</span>
            <span className="truncate">{receipt ? cashLabel : counterLabel}</span>
            <span>{formatMoney(amount)}</span>
            <span className="text-slate-500">Кт</span>
            <span className="truncate">
              {receipt ? counterLabel : cashLabel}
              {draft.partnerName && <span className="text-slate-500"> · {draft.partnerName}</span>}
            </span>
            <span>{formatMoney(amount)}</span>
          </div>
        </div>

        {submitError ? <ErrorAlert error={submitError} className="mt-4" /> : null}
        {showErrors && !valid && !submitError && (
          <ErrorAlert error="Формын алдааг засна уу" className="mt-4" />
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <Button onClick={() => navigate(doc ? `/treasury/documents/${doc.id}` : '/treasury/documents')} disabled={pending}>
            Болих
          </Button>
          <Button icon={<Save className="size-4" />} loading={saveMutation.isPending && !confirmPost} disabled={pending} onClick={() => void submit(false)}>
            Хадгалах
          </Button>
          <Button
            variant="success"
            icon={<Send className="size-4" />}
            disabled={pending || period?.status === 'closed'}
            title={period?.status === 'closed' ? 'Хаагдсан тайлант үед батлах боломжгүй' : undefined}
            onClick={() => {
              setShowErrors(true);
              if (valid) setConfirmPost(true);
            }}
          >
            Батлах
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmPost}
        title="Баримт батлах"
        confirmLabel="Хадгалаад батлах"
        tone="success"
        loading={pending}
        onConfirm={() => void submit(true)}
        onClose={() => setConfirmPost(false)}
      >
        <p>
          <b>{formatMoney(amount)}</b> төгрөгийн {CashDocTypeLabel[draft.type].toLowerCase()}ын баримтыг батлах уу? Дугаар олгогдож, журналын
          бичилт үүснэ. Дараа нь засах боломжгүй — зөвхөн цуцална.
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Хадгалаагүй өөрчлөлт байна"
        confirmLabel="Хадгалахгүй гарах"
        cancelLabel="Үлдэх"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      >
        <p>Энэ баримтад хадгалаагүй өөрчлөлт байна. Хуудаснаас гарвал өөрчлөлт алга болно.</p>
      </ConfirmDialog>
    </div>
  );
}
