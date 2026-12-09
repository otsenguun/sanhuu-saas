import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Plus, Save, Send, Trash, X } from 'lucide-react';
import {
  InvoiceKindLabel,
  VatTreatment,
  VatTreatmentLabel,
  formatMoney,
  type Account,
  type Invoice,
  type InvoiceKind,
  type InvoicingSettings,
  type Item,
  type Warehouse,
} from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useInvoice, useInventorySettings, useInvoicingSettings, useItems, usePeriods, useWarehouses, usePostInvoice, useSaveInvoice, useTaxRates } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { Amount } from '@/components/ledger';
import { ItemPicker, WarehouseSelect } from '@/components/inventory';
import { formatQty } from '@/lib/inventory';
import { invoiceListPath, invoicePath } from '@/lib/invoicing';
import { MoneyInput } from '@/components/MoneyInput';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, InfoAlert, Input, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { useModuleAccess } from '@/lib/module-access';
import { currentYear, isValidIsoDate, today } from '@/lib/dates';
import { moneyFieldClass } from '@/lib/form-styles';
import {
  computeDraftTotals,
  draftFromInvoice,
  emptyInvoiceLine,
  hasInvoiceErrors,
  invoiceAccountOptions,
  sanitizeQuantity,
  toInvoiceInput,
  validateInvoiceDraft,
  type InvoiceDraft,
  type InvoiceDraftLine,
} from '@/lib/invoice-form';
import { vatRateOn } from '@/lib/invoice-calc';

export const SalesInvoiceFormPage = () => <InvoiceFormPage kind="sales" />;
export const PurchaseInvoiceFormPage = () => <InvoiceFormPage kind="purchase" />;

function InvoiceFormPage({ kind }: { kind: InvoiceKind }) {
  const { id } = useParams();
  const invQ = useInvoice(kind, id);
  const accountsQ = useAccounts();
  const settingsQ = useInvoicingSettings();
  const ratesQ = useTaxRates();
  const { company } = useCurrentCompany();
  const itemsQ = useItems({ pageSize: 200 });
  const whQ = useWarehouses();
  const invSettingsQ = useInventorySettings();

  const loading = accountsQ.isLoading || settingsQ.isLoading || ratesQ.isLoading || (id && invQ.isLoading);
  if (loading) return <PageLoader />;
  const err = accountsQ.error ?? settingsQ.error ?? ratesQ.error ?? (id ? invQ.error : null);
  if (err) return <ErrorAlert error={err} />;

  const inv = id ? (invQ.data ?? null) : null;
  const list = invoiceListPath(kind);
  if (inv && inv.status !== 'draft') {
    return (
      <div className="max-w-2xl space-y-3">
        <InfoAlert tone="amber">Батлагдсан эсвэл цуцлагдсан нэхэмжлэхийг засах боломжгүй.</InfoAlert>
        <LinkButton to={invoicePath(kind, inv.id)} icon={<ArrowLeft className="size-4" />}>
          Нэхэмжлэх рүү буцах
        </LinkButton>
      </div>
    );
  }

  const settings = settingsQ.data!;
  const isVatPayer = settings.companyIsVatPayer ?? company?.isVatPayer ?? false;
  const defaultAccount = kind === 'sales' ? settings.defaultRevenueAccount : settings.defaultExpenseAccount;
  const t = today();
  const initial = draftFromInvoice(inv, {
    date: t,
    lines: [emptyInvoiceLine({ accountId: defaultAccount?.id ?? '', vatTreatment: isVatPayer ? 'standard' : 'none' })],
  });

  return (
    <InvoiceForm
      key={inv?.id ?? 'new'}
      kind={kind}
      invoice={inv}
      initial={initial}
      accounts={accountsQ.data ?? []}
      settings={settings}
      isVatPayer={isVatPayer}
      rates={ratesQ.data ?? []}
      listPath={list}
      items={itemsQ.data?.items ?? []}
      warehouses={whQ.data ?? []}
      defaultWarehouseId={invSettingsQ.data?.defaultWarehouseId ?? ''}
    />
  );
}

function InvoiceForm({
  kind,
  invoice,
  initial,
  accounts,
  settings,
  isVatPayer,
  rates,
  listPath,
  items,
  warehouses,
  defaultWarehouseId,
}: {
  kind: InvoiceKind;
  invoice: Invoice | null;
  initial: InvoiceDraft;
  accounts: Account[];
  settings: InvoicingSettings;
  isVatPayer: boolean;
  rates: import('@sanhuu/shared').TaxRate[];
  listPath: string;
  items: Item[];
  warehouses: Warehouse[];
  defaultWarehouseId: string;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const saveMutation = useSaveInvoice(kind);
  const postMutation = usePostInvoice(kind);
  const [draft, setDraft] = useState<InvoiceDraft>(initial);
  const [initialSnapshot] = useState(() => JSON.stringify(initial));
  const [showErrors, setShowErrors] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const allowLeave = useRef(false);
  const sales = kind === 'sales';

  const set = (patch: Partial<InvoiceDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setLine = (key: string, patch: Partial<InvoiceDraftLine>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));

  const usedItemIds = new Set(draft.lines.map((l) => l.itemId));
  const pickableItems = useMemo(() => items.filter((i) => i.isActive || usedItemIds.has(i.id)), [items, draft.lines]); // eslint-disable-line react-hooks/exhaustive-deps
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const hasItem = draft.lines.some((l) => l.itemId);
  const { allowed: invAllowed } = useModuleAccess('inventory');
  const pickItem = (key: string, itemId: string) => {
    const it = itemById.get(itemId);
    setDraft((d) => ({
      ...d,
      warehouseId: d.warehouseId || defaultWarehouseId,
      lines: d.lines.map((l) => {
        if (l.key !== key) return l;
        if (!it) return { ...l, itemId: '' };
        return {
          ...l,
          itemId,
          description: l.description.trim() ? l.description : it.name,
          unitPrice: sales && !l.unitPrice.trim() && it.salesPrice ? it.salesPrice : l.unitPrice,
        };
      }),
    }));
  };

  const accountOptions = useMemo(() => invoiceAccountOptions(accounts, kind), [accounts, kind]);
  const standardRate = isValidIsoDate(draft.date) ? vatRateOn(rates, draft.date) : null;
  const calc = useMemo(() => computeDraftTotals(draft.lines, standardRate), [draft.lines, standardRate]);
  const errors = validateInvoiceDraft(draft, kind, accounts, isVatPayer);
  const hasErr = hasInvoiceErrors(errors);
  const pending = saveMutation.isPending || postMutation.isPending;
  const needsSettings = !settings.arAccount || !settings.apAccount || !settings.outputVatAccount || !settings.inputVatAccount;

  const year = isValidIsoDate(draft.date) ? Number(draft.date.slice(0, 4)) : currentYear();
  const periodsQ = usePeriods(year);
  const period = isValidIsoDate(draft.date) ? periodsQ.data?.find((p) => p.startDate <= draft.date && draft.date <= p.endDate) : undefined;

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
    if (hasErr) {
      setConfirmPost(false);
      return;
    }
    let input;
    try {
      input = toInvoiceInput(kind, draft, settings.defaultExpenseAccount?.id ?? accountOptions[0]?.id ?? '');
    } catch (e) {
      const issues = (e as { issues?: { message: string }[] }).issues;
      setSubmitError(issues ? [...new Set(issues.map((i) => i.message))].join('\n') : e);
      setConfirmPost(false);
      return;
    }
    let saved: Invoice;
    try {
      saved = await saveMutation.mutateAsync({ id: invoice?.id, input });
    } catch (e) {
      setSubmitError(e);
      setConfirmPost(false);
      return;
    }
    allowLeave.current = true;
    if (andPost) {
      try {
        const posted = await postMutation.mutateAsync(saved.id);
        toast.success(`Нэхэмжлэх батлагдлаа: ${posted.number ?? ''} (журнал ${posted.journalEntryNumber ?? ''})`);
      } catch (e) {
        toast.error(`Ноорог хадгалагдсан боловч батлах үед алдаа гарлаа:\n${errorMessage(e)}`);
      }
    } else {
      toast.success(invoice ? 'Ноорог шинэчлэгдлээ' : 'Ноорог хадгалагдлаа');
    }
    setConfirmPost(false);
    navigate(invoicePath(kind, saved.id), { replace: !invoice });
  };

  const lineErr = (key: string, f: 'description' | 'accountId' | 'quantity' | 'unitPrice' | 'vatTreatment') =>
    showErrors ? errors.line[key]?.[f] : undefined;
  const treatments = isVatPayer ? VatTreatment.options : (['none'] as const);

  return (
    <div className="max-w-6xl">
      <PageHeader
        title={invoice ? `Ноорог ${InvoiceKindLabel[kind].toLowerCase()} засах` : `Шинэ ${InvoiceKindLabel[kind].toLowerCase()}`}
        subtitle="Хадгалахад ноорог үүснэ. Батлахад дугаар олгогдож, журналын бичилт автоматаар үүснэ."
        back={
          <Link
            to={invoice ? invoicePath(kind, invoice.id) : listPath}
            className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="size-3.5" /> {invoice ? 'Нэхэмжлэх рүү буцах' : `${InvoiceKindLabel[kind]} жагсаалт`}
          </Link>
        }
      />

      {needsSettings && (
        <InfoAlert tone="amber" className="mb-3">
          Борлуулалтын тохиргоо дутуу байна (авлага, өглөг, НӨАТ-ын данс). Батлахаас өмнө{' '}
          <Link to="/settings/invoicing" className="font-medium underline">
            тохиргоо
          </Link>{' '}
          хийнэ үү.
        </InfoAlert>
      )}
      {!isVatPayer && (
        <InfoAlert className="mb-3">Компани НӨАТ төлөгч биш тул бүх мөр «НӨАТ-гүй» байна.</InfoAlert>
      )}

      <Card className="p-4">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label={sales ? 'Худалдан авагч' : 'Нийлүүлэгч'} required error={showErrors ? errors.partnerId : undefined} className="md:col-span-2">
            <PartnerPicker
              value={draft.partnerId}
              label={draft.partnerName}
              role={sales ? 'customer' : 'supplier'}
              invalid={showErrors && !!errors.partnerId}
              placeholder={sales ? 'Худалдан авагчийн нэр, регистр…' : 'Нийлүүлэгчийн нэр, регистр…'}
              onChange={(p) => set({ partnerId: p?.id ?? '', partnerName: p?.name ?? '' })}
            />
          </Field>
          <Field label="Огноо" htmlFor="inv-date" required error={showErrors ? errors.date : undefined}>
            <Input id="inv-date" type="date" value={draft.date} invalid={showErrors && !!errors.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field
            label="Төлөх хугацаа"
            htmlFor="inv-due"
            error={showErrors ? errors.dueDate : undefined}
            hint="Хоосон бол нэхэмжлэхийн огноо"
          >
            <Input
              id="inv-due"
              type="date"
              value={draft.dueDate}
              min={draft.date || undefined}
              invalid={showErrors && !!errors.dueDate}
              onChange={(e) => set({ dueDate: e.target.value })}
            />
          </Field>
          {!sales && (
            <Field label="Нийлүүлэгчийн нэхэмжлэхийн дугаар" htmlFor="inv-sup-no">
              <Input
                id="inv-sup-no"
                value={draft.supplierInvoiceNumber}
                maxLength={100}
                onChange={(e) => set({ supplierInvoiceNumber: e.target.value })}
              />
            </Field>
          )}
          {hasItem && invAllowed && (
            <Field label="Агуулах" htmlFor="inv-wh" required error={showErrors ? errors.warehouseId : undefined}>
              <WarehouseSelect id="inv-wh" warehouses={warehouses} value={draft.warehouseId} invalid={showErrors && !!errors.warehouseId} onChange={(warehouseId) => set({ warehouseId })} />
            </Field>
          )}
          <Field label="Лавлагаа" htmlFor="inv-ref">
            <Input id="inv-ref" value={draft.reference} maxLength={100} onChange={(e) => set({ reference: e.target.value })} />
          </Field>
          <Field label="Тэмдэглэл" htmlFor="inv-desc" className={sales ? 'md:col-span-2' : 'md:col-span-2'}>
            <Input id="inv-desc" value={draft.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </div>

        {!invAllowed && (
          <InfoAlert>Таны багцад «Бараа материал» модуль ороогүй тул мөрөнд бараа сонгох боломжгүй. Багц ахиулна уу.</InfoAlert>
        )}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[68rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                <th className="w-8 py-2 pr-1">№</th>
                <th className="w-52 px-1 py-2">Бараа материал</th>
                <th className="px-1 py-2">Бараа, үйлчилгээний тайлбар</th>
                <th className="w-56 px-1 py-2">{sales ? 'Орлогын данс' : 'Зардал / хөрөнгийн данс'}</th>
                <th className="w-20 px-1 py-2 text-right">Тоо</th>
                <th className="w-32 px-1 py-2 text-right">Нэгжийн үнэ</th>
                <th className="w-40 px-1 py-2">НӨАТ</th>
                <th className="w-28 px-1 py-2 text-right">Цэвэр дүн</th>
                <th className="w-24 px-1 py-2 text-right">НӨАТ</th>
                <th className="w-28 px-1 py-2 text-right">Нийт</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((l, i) => {
                const c = calc.lines[i];
                return (
                  <tr key={l.key} className="border-b border-slate-100 align-top">
                    <td className="py-2 pr-1 text-xs text-slate-400">{i + 1}</td>
                    <td className="px-1 py-1.5">
                      {invAllowed || l.itemId ? (
                      <div className="flex items-center gap-1">
                        <ItemPicker items={pickableItems} value={l.itemId} placeholder="Бараа (заавал биш)" className="min-w-0 flex-1" onChange={(itemId) => pickItem(l.key, itemId)} />
                        {l.itemId && (
                          <button type="button" aria-label="Бараа арилгах" onClick={() => pickItem(l.key, '')} className="rounded p-1 text-slate-400 hover:text-slate-700">
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                      {sales && l.itemId && itemById.get(l.itemId) && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          Үлдэгдэл: {formatQty(itemById.get(l.itemId)!.quantityOnHand)} {itemById.get(l.itemId)!.unit}
                        </p>
                      )}
                    </td>
                    <td className="px-1 py-1.5">
                      <Input
                        value={l.description}
                        maxLength={500}
                        invalid={!!lineErr(l.key, 'description')}
                        title={lineErr(l.key, 'description')}
                        aria-label="Тайлбар"
                        onChange={(e) => setLine(l.key, { description: e.target.value })}
                      />
                    </td>
                    <td className="px-1 py-1.5">
                      {!sales && l.itemId ? (
                        <p className="px-1 py-2 text-xs text-slate-500">Бараа материалын данс</p>
                      ) : (
                      <AccountPicker
                        options={accountOptions}
                        allAccounts={accounts}
                        value={l.accountId}
                        invalid={!!lineErr(l.key, 'accountId')}
                        placeholder="Данс…"
                        className="h-9"
                        onChange={(accountId) => setLine(l.key, { accountId })}
                      />
                      )}
                      {lineErr(l.key, 'accountId') && <p className="mt-0.5 text-xs text-red-600">{lineErr(l.key, 'accountId')}</p>}
                    </td>
                    <td className="px-1 py-1.5">
                      <Input
                        inputMode="decimal"
                        className="text-right tabular-nums"
                        value={l.quantity}
                        invalid={!!lineErr(l.key, 'quantity')}
                        title={lineErr(l.key, 'quantity')}
                        aria-label="Тоо хэмжээ"
                        onChange={(e) => {
                          const q = sanitizeQuantity(e.target.value);
                          if (q !== null) setLine(l.key, { quantity: q });
                        }}
                      />
                    </td>
                    <td className="px-1 py-1.5">
                      <MoneyInput
                        value={l.unitPrice}
                        aria-label="Нэгжийн үнэ"
                        invalid={!!lineErr(l.key, 'unitPrice')}
                        title={lineErr(l.key, 'unitPrice')}
                        className={moneyFieldClass(!!lineErr(l.key, 'unitPrice'))}
                        onValueChange={(unitPrice) => setLine(l.key, { unitPrice })}
                      />
                    </td>
                    <td className="px-1 py-1.5">
                      <Select
                        value={l.vatTreatment}
                        disabled={!isVatPayer}
                        invalid={!!lineErr(l.key, 'vatTreatment')}
                        aria-label="НӨАТ"
                        onChange={(e) => setLine(l.key, { vatTreatment: e.target.value as VatTreatment })}
                      >
                        {treatments.map((tr) => (
                          <option key={tr} value={tr}>
                            {VatTreatmentLabel[tr]}
                            {tr === 'standard' && standardRate ? ` ${Number(standardRate)}%` : ''}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-1 py-2 text-right">
                      <Amount value={c.net} />
                    </td>
                    <td className="px-1 py-2 text-right">
                      <Amount value={c.vat} />
                    </td>
                    <td className="px-1 py-2 text-right font-medium">
                      <Amount value={c.total} />
                    </td>
                    <td className="py-1.5 pl-1">
                      <button
                        type="button"
                        aria-label="Мөр устгах"
                        disabled={draft.lines.length <= 1}
                        onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((x) => x.key !== l.key) }))}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                      >
                        <Trash className="size-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {showErrors && errors.lines && <p className="mt-1 text-xs text-red-600">{errors.lines}</p>}

        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <Button
            icon={<Plus className="size-4" />}
            onClick={() =>
              setDraft((d) => {
                const last = d.lines[d.lines.length - 1];
                return {
                  ...d,
                  lines: [...d.lines, emptyInvoiceLine({ accountId: last?.accountId ?? '', vatTreatment: last?.vatTreatment ?? (isVatPayer ? 'standard' : 'none') })],
                };
              })
            }
          >
            Мөр нэмэх
          </Button>
          <dl className="w-72 space-y-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Цэвэр дүн</dt>
              <dd>
                <Amount value={calc.net} />
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">НӨАТ</dt>
              <dd>
                <Amount value={calc.vat} />
              </dd>
            </div>
            <div className={cn('flex justify-between border-t border-slate-300 pt-1 text-base font-semibold')}>
              <dt>Нийт дүн</dt>
              <dd>
                <Amount value={calc.total} />
              </dd>
            </div>
          </dl>
        </div>

        {isValidIsoDate(draft.date) && periodsQ.isSuccess && !period && (
          <InfoAlert tone="amber" className="mt-4">
            {draft.date} огноонд тайлант үе бүртгэгдээгүй байна. Батлахаас өмнө «Тайлант үе» цэснээс шинэ жил нээнэ үү.
          </InfoAlert>
        )}
        {period?.status === 'closed' && (
          <InfoAlert tone="amber" className="mt-4">
            {period.year} оны {period.month}-р сарын тайлант үе хаагдсан тул батлах боломжгүй.
          </InfoAlert>
        )}

        {submitError != null && <ErrorAlert error={submitError} className="mt-4" />}
        {showErrors && hasErr && !submitError && <ErrorAlert error="Формын алдааг засна уу" className="mt-4" />}

        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <Button onClick={() => navigate(invoice ? invoicePath(kind, invoice.id) : listPath)} disabled={pending}>
            Болих
          </Button>
          <Button icon={<Save className="size-4" />} loading={saveMutation.isPending && !confirmPost} disabled={pending} onClick={() => void submit(false)}>
            Хадгалах
          </Button>
          <Button
            variant="success"
            icon={<Send className="size-4" />}
            disabled={pending || period?.status === 'closed'}
            onClick={() => {
              setShowErrors(true);
              if (!hasErr) setConfirmPost(true);
            }}
          >
            Батлах
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmPost}
        title="Нэхэмжлэх батлах"
        confirmLabel="Хадгалаад батлах"
        tone="success"
        loading={pending}
        onConfirm={() => void submit(true)}
        onClose={() => setConfirmPost(false)}
      >
        <p>
          <b>{formatMoney(calc.total)}</b> төгрөгийн {InvoiceKindLabel[kind].toLowerCase()}ийг батлах уу? Дугаар олгогдож, журналын бичилт үүснэ. Дараа
          нь засах боломжгүй — зөвхөн цуцална.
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
        <p>Энэ нэхэмжлэхэд хадгалаагүй өөрчлөлт байна. Хуудаснаас гарвал өөрчлөлт алга болно.</p>
      </ConfirmDialog>
    </div>
  );
}
