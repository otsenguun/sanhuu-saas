import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Plus, Save, Send, Trash } from 'lucide-react';
import {
  InventoryDocumentType,
  InventoryDocumentTypeLabel,
  formatMoney,
  type Account,
  type InventoryDocument,
  type InventorySettings,
  type Item,
  type Warehouse,
} from '@sanhuu/shared';
import {
  useAccounts,
  useInventoryDocument,
  useInventorySettings,
  useItems,
  usePostInventoryDocument,
  useSaveInventoryDocument,
  useWarehouses,
} from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { AccountPicker } from '@/components/AccountPicker';
import { ItemPicker, Qty, WarehouseSelect } from '@/components/inventory';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, InfoAlert, Input, LinkButton, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { today } from '@/lib/dates';
import {
  changeDocType,
  computeLineAmount,
  draftFromDocument,
  emptyLine,
  isDraftValid,
  parseInventoryInput,
  sanitizeQtyInput,
  sanitizeUnitCostInput,
  sumLineAmounts,
  validateInventoryDraft,
  type InvDocDraft,
  type InvLineDraft,
} from '@/lib/inventory';

/** /inventory/documents/new?type=receipt эсвэл /inventory/documents/:id/edit */
export function InventoryDocumentFormPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const docQ = useInventoryDocument(id);
  const accountsQ = useAccounts();
  const whQ = useWarehouses(true);
  const settingsQ = useInventorySettings();
  const itemsQ = useItems({ isActive: 'true', pageSize: 200 });

  const loading = accountsQ.isLoading || whQ.isLoading || settingsQ.isLoading || itemsQ.isLoading || (id && docQ.isLoading);
  if (loading) return <PageLoader />;
  const err = accountsQ.error ?? whQ.error ?? settingsQ.error ?? itemsQ.error ?? (id ? docQ.error : null);
  if (err) return <ErrorAlert error={err} />;

  const doc = id ? (docQ.data ?? null) : null;
  if (doc && doc.status !== 'draft') {
    return (
      <div className="max-w-2xl space-y-3">
        <InfoAlert tone="amber">Батлагдсан эсвэл цуцлагдсан баримтыг засах боломжгүй.</InfoAlert>
        <LinkButton to={`/inventory/documents/${doc.id}`} icon={<ArrowLeft className="size-4" />}>
          Баримт руу буцах
        </LinkButton>
      </div>
    );
  }

  const warehouses = whQ.data ?? [];
  const settings = settingsQ.data!;
  const accounts = accountsQ.data ?? [];
  const typeParam = params.get('type');
  const type: InventoryDocumentType = InventoryDocumentType.safeParse(typeParam).success ? (typeParam as InventoryDocumentType) : 'receipt';
  const defaultWh = warehouses.find((w) => w.id === settings.defaultWarehouseId && w.isActive)?.id ?? warehouses.find((w) => w.isActive)?.id ?? '';

  return (
    <InventoryDocumentForm
      key={doc?.id ?? 'new'}
      doc={doc}
      initial={draftFromDocument(doc, { type, date: today(), warehouseId: defaultWh, counterAccountId: counterDefault(type, settings, accounts) })}
      settings={settings}
      accounts={accounts}
      warehouses={warehouses}
      items={itemsQ.data?.items ?? []}
    />
  );
}

/** Орлого: 3101 Өглөг (байвал); зарлага: тохиргооны борлуулсан барааны өртөг */
function counterDefault(type: InventoryDocumentType, settings: InventorySettings, accounts: Account[]): string {
  if (type === 'receipt') return accounts.find((a) => a.code === '3101' && isPostableAccount(a))?.id ?? '';
  if (type === 'issue') return settings.cogsAccount?.id ?? '';
  return '';
}

function InventoryDocumentForm({
  doc,
  initial,
  settings,
  accounts,
  warehouses,
  items,
}: {
  doc: InventoryDocument | null;
  initial: InvDocDraft;
  settings: InventorySettings;
  accounts: Account[];
  warehouses: Warehouse[];
  items: Item[];
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const save = useSaveInventoryDocument();
  const postM = usePostInventoryDocument();
  const [draft, setDraft] = useState<InvDocDraft>(initial);
  const [snapshot] = useState(() => JSON.stringify(initial));
  const [showErrors, setShowErrors] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const allowLeave = useRef(false);
  const set = (patch: Partial<InvDocDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setLine = (key: string, patch: Partial<InvLineDraft>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));

  const errors = validateInventoryDraft(draft);
  const valid = isDraftValid(errors);
  const pending = save.isPending || postM.isPending;
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const counterOptions = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const { type } = draft;
  const isReceipt = type === 'receipt';
  const isIssue = type === 'issue';
  const isAdj = type === 'adjustment';

  const dirty = JSON.stringify(draft) !== snapshot;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const submit = async (andPost: boolean) => {
    setShowErrors(true);
    setSubmitError(null);
    if (!valid) {
      setConfirmPost(false);
      return;
    }
    const parsed = parseInventoryInput(draft);
    if (!parsed.ok) {
      setSubmitError(parsed.message);
      setConfirmPost(false);
      return;
    }
    let saved: InventoryDocument;
    try {
      saved = await save.mutateAsync({ id: doc?.id, input: parsed.data });
    } catch (e) {
      setSubmitError(e);
      setConfirmPost(false);
      return;
    }
    allowLeave.current = true;
    if (andPost) {
      try {
        const posted = await postM.mutateAsync(saved.id);
        toast.success(`Баримт батлагдлаа: ${posted.number ?? ''}`);
      } catch (e) {
        toast.error(`Ноорог хадгалагдсан боловч батлах үед алдаа гарлаа:\n${errorMessage(e)}`);
      }
    } else {
      toast.success(doc ? 'Ноорог шинэчлэгдлээ' : 'Ноорог хадгалагдлаа');
    }
    setConfirmPost(false);
    navigate(`/inventory/documents/${saved.id}`, { replace: !doc });
  };

  const hErr = (k: keyof InvDocDraft & keyof typeof errors.header) => (showErrors ? errors.header[k] : undefined);
  const lErr = (i: number, k: 'itemId' | 'quantity' | 'unitCost' | 'countedQuantity') => (showErrors ? errors.lines[i]?.[k] : undefined);
  const total = sumLineAmounts(draft.lines);

  const th = 'px-2 py-2 text-xs font-medium text-slate-500';
  return (
    <div className="max-w-6xl">
      <PageHeader
        title={doc ? `${InventoryDocumentTypeLabel[draft.type]} засах` : `Шинэ: ${InventoryDocumentTypeLabel[draft.type].toLowerCase()}`}
        subtitle="Ноорог баримт нөөц, журналд нөлөөлөхгүй. Батлахад хөдөлгөөн болон журналын бичилт үүснэ."
        back={
          <button type="button" onClick={() => navigate(-1)} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> Буцах
          </button>
        }
      />
      <Card className="space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-4">
          {!doc && (
            <Field label="Төрөл" htmlFor="doc-type">
              <select
                id="doc-type"
                value={draft.type}
                className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm"
                onChange={(e) => {
                  const t = e.target.value as InventoryDocumentType;
                  setDraft((d) => changeDocType(d, t, counterDefault(t, settings, accounts)));
                }}
              >
                {InventoryDocumentType.options.map((t) => (
                  <option key={t} value={t}>
                    {InventoryDocumentTypeLabel[t]}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Огноо" htmlFor="doc-date" required error={hErr('date')}>
            <Input id="doc-date" type="date" value={draft.date} invalid={!!hErr('date')} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label={type === 'transfer' ? 'Эх агуулах' : 'Агуулах'} htmlFor="doc-wh" required error={hErr('warehouseId')}>
            <WarehouseSelect id="doc-wh" warehouses={warehouses} value={draft.warehouseId} invalid={!!hErr('warehouseId')} onChange={(v) => set({ warehouseId: v })} />
          </Field>
          {type === 'transfer' && (
            <Field label="Хүлээн авах агуулах" htmlFor="doc-to-wh" required error={hErr('toWarehouseId')}>
              <WarehouseSelect id="doc-to-wh" warehouses={warehouses} value={draft.toWarehouseId} invalid={!!hErr('toWarehouseId')} onChange={(v) => set({ toWarehouseId: v })} />
            </Field>
          )}
          {isReceipt && (
            <Field label="Нийлүүлэгч" htmlFor="doc-partner" hint="Заавал биш">
              <PartnerPicker
                id="doc-partner"
                value={draft.partnerId}
                label={draft.partnerLabel}
                role="supplier"
                onChange={(p) => set({ partnerId: p?.id ?? '', partnerLabel: p?.name ?? '' })}
              />
            </Field>
          )}
          {(isReceipt || isIssue) && (
            <Field
              label={isReceipt ? 'Кредит данс (өглөг, касс…)' : 'Дебит данс (өртөг, зардал…)'}
              htmlFor="doc-counter"
              required
              error={hErr('counterAccountId')}
              className="md:col-span-2"
            >
              <AccountPicker
                id="doc-counter"
                options={counterOptions}
                allAccounts={accounts}
                value={draft.counterAccountId}
                invalid={!!hErr('counterAccountId')}
                onChange={(v) => set({ counterAccountId: v })}
                className="h-9"
              />
            </Field>
          )}
          <Field label="Тайлбар" htmlFor="doc-desc" className="md:col-span-2">
            <Input id="doc-desc" value={draft.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </div>

        <div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left">
                <th className={`${th} w-8`}>№</th>
                <th className={th}>Бараа</th>
                {isAdj && <th className={`${th} w-28 text-right`}>Системийн үлдэгдэл</th>}
                {isAdj ? <th className={`${th} w-32 text-right`}>Тоолсон тоо</th> : <th className={`${th} w-32 text-right`}>Тоо хэмжээ</th>}
                {(isReceipt || isAdj) && <th className={`${th} w-36 text-right`}>{isAdj ? 'Нэгж өртөг (илүүд)' : 'Нэгж өртөг'}</th>}
                {isReceipt && <th className={`${th} w-32 text-right`}>Дүн</th>}
                <th className={`${th} w-10`} />
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((l, i) => {
                const it = itemById.get(l.itemId);
                const amount = computeLineAmount(l.quantity, l.unitCost);
                const over = isIssue && it && Number(l.quantity) > Number(it.quantityOnHand);
                return (
                  <tr key={l.key} className="align-top">
                    <td className="px-2 py-1.5 pt-3 text-xs text-slate-400">{i + 1}</td>
                    <td className="px-2 py-1.5">
                      <ItemPicker items={items} value={l.itemId} invalid={!!lErr(i, 'itemId')} onChange={(v) => setLine(l.key, { itemId: v })} />
                      {lErr(i, 'itemId') && <p className="mt-0.5 text-xs text-red-600">{lErr(i, 'itemId')}</p>}
                      {it && isIssue && (
                        <p className={`mt-0.5 text-xs ${over ? 'text-red-600' : 'text-slate-500'}`}>
                          Үлдэгдэл: <Qty value={it.quantityOnHand} /> {it.unit}
                          {over && ' — үлдэгдлээс их байна'}
                        </p>
                      )}
                    </td>
                    {isAdj && (
                      <td className="px-2 py-1.5 pt-3 text-right text-slate-600">
                        {it ? (
                          <>
                            <Qty value={it.quantityOnHand} /> {it.unit}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1">
                        <Input
                          inputMode="decimal"
                          className="text-right tabular-nums"
                          aria-label="Тоо хэмжээ"
                          value={isAdj ? l.countedQuantity : l.quantity}
                          invalid={!!lErr(i, isAdj ? 'countedQuantity' : 'quantity')}
                          onChange={(e) => {
                            const v = sanitizeQtyInput(e.target.value);
                            if (v !== null) setLine(l.key, isAdj ? { countedQuantity: v } : { quantity: v });
                          }}
                        />
                        {it && <span className="w-8 shrink-0 text-xs text-slate-400">{it.unit}</span>}
                      </div>
                      {(lErr(i, 'quantity') || lErr(i, 'countedQuantity')) && <p className="mt-0.5 text-xs text-red-600">{lErr(i, 'quantity') ?? lErr(i, 'countedQuantity')}</p>}
                    </td>
                    {(isReceipt || isAdj) && (
                      <td className="px-2 py-1.5">
                        <Input
                          inputMode="decimal"
                          className="text-right tabular-nums"
                          aria-label="Нэгж өртөг"
                          placeholder={isAdj ? 'Дундаж өртөг' : ''}
                          value={l.unitCost}
                          invalid={!!lErr(i, 'unitCost')}
                          onChange={(e) => {
                            const v = sanitizeUnitCostInput(e.target.value);
                            if (v !== null) setLine(l.key, { unitCost: v });
                          }}
                        />
                        {lErr(i, 'unitCost') && <p className="mt-0.5 text-xs text-red-600">{lErr(i, 'unitCost')}</p>}
                      </td>
                    )}
                    {isReceipt && <td className="px-2 py-1.5 pt-3 text-right tabular-nums">{amount ? formatMoney(amount) : ''}</td>}
                    <td className="px-1 py-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Мөр устгах"
                        disabled={draft.lines.length <= 1}
                        onClick={() => set({ lines: draft.lines.filter((x) => x.key !== l.key) })}
                        icon={<Trash className="size-4" />}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {isReceipt && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-semibold">
                  <td colSpan={4} className="px-2 py-2 text-right text-xs text-slate-600">
                    Нийт дүн
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatMoney(total)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
          {showErrors && errors.header.lines && <p className="mt-1 text-xs text-red-600">{errors.header.lines}</p>}
          <Button className="mt-2" size="sm" icon={<Plus className="size-4" />} onClick={() => set({ lines: [...draft.lines, emptyLine()] })}>
            Мөр нэмэх
          </Button>
        </div>

        <ErrorAlert error={submitError} />
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
          <Button onClick={() => navigate(-1)} disabled={pending}>
            Болих
          </Button>
          <Button icon={<Save className="size-4" />} loading={save.isPending && !postM.isPending} onClick={() => void submit(false)}>
            Ноорог хадгалах
          </Button>
          <Button
            variant="success" write
            icon={<Send className="size-4" />}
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
        <p>{InventoryDocumentTypeLabel[draft.type]}-ийг батлах уу? Дугаар олгогдож, нөөцийн хөдөлгөөн болон журналын бичилт үүснэ. Дараа нь засах боломжгүй — зөвхөн цуцална.</p>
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
