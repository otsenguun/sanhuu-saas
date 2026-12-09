import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Ban, ClipboardPaste, Plus, Save, Trash } from 'lucide-react';
import { formatMoney, type InventoryDocumentSummary } from '@sanhuu/shared';
import { useAllActiveItems, useCreateInventoryOpening, useCurrentCompany, useInventoryOpening, useWarehouses } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { InvStatusBadge, ItemPicker, WarehouseSelect } from '@/components/inventory';
import { Button, Card, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader, Textarea } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDate, isValidIsoDate, today } from '@/lib/dates';
import { newLineKey, sanitizeQtyInput, sanitizeUnitCostInput } from '@/lib/inventory';
import {
  defaultOpeningDate,
  mergeOpeningRows,
  openingLineAmount,
  openingTotal,
  parseOpeningPaste,
  type OpeningLineDraft,
  type PasteError,
} from '@/lib/inventory-opening';
import { canWriteInvoicing } from '@/lib/permissions';
import { CancelDialog } from './DocumentDetailPage';

const blankLine = (): OpeningLineDraft => ({ key: newLineKey(), itemId: '', quantity: '', unitCost: '' });

function OpeningForm({ ledgerOpeningDate }: { ledgerOpeningDate: string | null }) {
  const toast = useToast();
  const whQ = useWarehouses();
  const itemsQ = useAllActiveItems();
  const create = useCreateInventoryOpening();
  const [warehouseId, setWarehouseId] = useState('');
  const [date, setDate] = useState(defaultOpeningDate(ledgerOpeningDate, today()));
  const [description, setDescription] = useState('Эхний үлдэгдэл');
  const [lines, setLines] = useState<OpeningLineDraft[]>([blankLine()]);
  const [paste, setPaste] = useState('');
  const [pasteErrors, setPasteErrors] = useState<PasteError[]>([]);
  const [touched, setTouched] = useState(false);

  const items = useMemo(() => itemsQ.data ?? [], [itemsQ.data]);
  const warehouses = whQ.data ?? [];
  const setLine = (key: string, patch: Partial<OpeningLineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const applyPaste = () => {
    const res = parseOpeningPaste(paste, items);
    setPasteErrors(res.errors);
    if (res.rows.length > 0) setLines((ls) => mergeOpeningRows(ls, res.rows, newLineKey));
    if (res.errors.length === 0) setPaste('');
    else if (res.rows.length > 0) toast.success(`${res.rows.length} мөр нэмэгдлээ, ${res.errors.length} алдаатай`);
  };

  const errors = useMemo(() => {
    const h: Record<string, string> = {};
    if (!warehouseId) h.warehouseId = 'Агуулах сонгоно уу';
    if (!isValidIsoDate(date)) h.date = 'Огноо буруу байна';
    const l: Record<number, string> = {};
    const seen = new Set<string>();
    lines.forEach((x, i) => {
      if (!x.itemId) l[i] = 'Бараа сонгоно уу';
      else if (seen.has(x.itemId)) l[i] = 'Бараа давхардсан байна';
      else if (!(Number(x.quantity) > 0)) l[i] = 'Тоо хэмжээ 0-ээс их байна';
      else if (x.unitCost === '' || x.unitCost === '.') l[i] = 'Нэгж өртөг оруулна уу';
      seen.add(x.itemId);
    });
    return { h, l };
  }, [warehouseId, date, lines]);
  const valid = Object.keys(errors.h).length === 0 && Object.keys(errors.l).length === 0 && lines.length > 0;
  const total = openingTotal(lines);

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    try {
      const doc = await create.mutateAsync({
        warehouseId,
        date,
        description: description.trim() || 'Эхний үлдэгдэл',
        lines: lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitCost: l.unitCost })),
      });
      toast.success(`Эхний үлдэгдэл бүртгэгдлээ: ${doc.number ?? ''}`);
      setLines([blankLine()]);
      setPaste('');
      setTouched(false);
    } catch {
      /* create.error */
    }
  };

  if (whQ.isLoading || itemsQ.isLoading) return <PageLoader />;

  return (
    <Card className="mt-4 p-4">
      <h2 className="mb-3 text-sm font-semibold text-slate-800">Шинэ эхний үлдэгдэл</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Агуулах" htmlFor="op-wh" required error={touched ? errors.h.warehouseId : undefined}>
          <WarehouseSelect id="op-wh" warehouses={warehouses} value={warehouseId} invalid={touched && !!errors.h.warehouseId} onChange={setWarehouseId} />
        </Field>
        <Field label="Огноо" htmlFor="op-date" required error={touched ? errors.h.date : undefined}>
          <Input id="op-date" type="date" value={date} invalid={touched && !!errors.h.date} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </Field>
        <Field label="Тайлбар" htmlFor="op-desc">
          <Input id="op-desc" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </div>

      <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3">
        <Field label="Excel-ээс буулгах" htmlFor="op-paste" hint="Мөр бүр: код ⇥ тоо ⇥ нэгж өртөг (таслал «;» эсвэл «,»-ээр ялгасан, толгой мөртэй байж болно)">
          <Textarea id="op-paste" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'БР-001\t100\t1800.50'} className="font-mono text-xs" />
        </Field>
        <div className="mt-2 flex items-center gap-2">
          <Button icon={<ClipboardPaste className="size-4" />} disabled={paste.trim() === ''} onClick={applyPaste}>
            Хүснэгтэд нэмэх
          </Button>
          {pasteErrors.length > 0 && <span className="text-xs text-red-600">{pasteErrors.length} алдаа</span>}
        </div>
        {pasteErrors.length > 0 && (
          <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto text-xs text-red-700">
            {pasteErrors.map((e, i) => (
              <li key={i}>
                {e.line}-р мөр: {e.message}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <th className="w-10 px-2 py-2">№</th>
              <th className="px-2 py-2">Бараа</th>
              <th className="w-32 px-2 py-2 text-right">Тоо хэмжээ</th>
              <th className="w-36 px-2 py-2 text-right">Нэгж өртөг</th>
              <th className="w-36 px-2 py-2 text-right">Дүн</th>
              <th className="w-10 px-2 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => {
              const err = touched ? errors.l[i] : undefined;
              return (
                <tr key={l.key}>
                  <td className="px-2 py-1.5 text-xs text-slate-400">{i + 1}</td>
                  <td className="px-2 py-1.5">
                    <ItemPicker items={items} value={l.itemId} invalid={!!err} onChange={(v) => setLine(l.key, { itemId: v })} />
                    {err && <p className="mt-0.5 text-xs text-red-600">{err}</p>}
                  </td>
                  <td className="px-2 py-1.5">
                    <Input
                      inputMode="decimal"
                      aria-label="Тоо хэмжээ"
                      className="text-right"
                      value={l.quantity}
                      onChange={(e) => {
                        const v = sanitizeQtyInput(e.target.value);
                        if (v !== null) setLine(l.key, { quantity: v });
                      }}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <Input
                      inputMode="decimal"
                      aria-label="Нэгж өртөг"
                      className="text-right"
                      value={l.unitCost}
                      onChange={(e) => {
                        const v = sanitizeUnitCostInput(e.target.value);
                        if (v !== null) setLine(l.key, { unitCost: v });
                      }}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <Amount value={openingLineAmount(l)} />
                  </td>
                  <td className="px-2 py-1.5">
                    <button
                      type="button"
                      aria-label="Мөр устгах"
                      className="text-slate-400 hover:text-red-600"
                      onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blankLine()]))}
                    >
                      <Trash className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
              <td colSpan={4} className="px-2 py-2 text-right text-xs text-slate-600">
                Нийт дүн ({lines.filter((l) => l.itemId).length} бараа)
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{formatMoney(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="mt-3 flex items-center justify-between">
        <Button icon={<Plus className="size-4" />} onClick={() => setLines((ls) => [...ls, blankLine()])}>
          Мөр нэмэх
        </Button>
        <Button variant="primary" write icon={<Save className="size-4" />} loading={create.isPending} onClick={() => void submit()}>
          Бүртгэх
        </Button>
      </div>
      <ErrorAlert error={create.error} className="mt-3" />
    </Card>
  );
}

export function InventoryOpeningPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data, isLoading, error, refetch } = useInventoryOpening();
  const [cancelDoc, setCancelDoc] = useState<InventoryDocumentSummary | null>(null);

  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorAlert error={error ?? 'Өгөгдөл олдсонгүй'} onRetry={() => void refetch()} />;

  return (
    <div className="max-w-5xl">
      <PageHeader title="Эхний үлдэгдэл" subtitle="Бараа материалын эхний үлдэгдлийн баримтууд ба санхүүгийн үлдэгдэлтэй тулгалт" />
      <InfoAlert>
        Эхний үлдэгдлийн нөөц журналын бичилтгүйгээр бүртгэгдэнэ — мөнгөн дүн нь санхүүгийн эхний үлдэгдэлд аль хэдийн орсон байдаг.{' '}
        <Link to="/settings/opening-balances" className="font-medium underline">
          Санхүүгийн эхний үлдэгдэл
        </Link>
        -ийн бараа материалын дансны дүнтэй доорх тулгалтаар шалгана уу.
      </InfoAlert>

      <Card className="mt-4 overflow-x-auto">
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <h2 className="font-semibold text-slate-800">Тулгалт</h2>
          <span className="text-xs text-slate-500">
            Санхүүгийн эхний үлдэгдлийн огноо: {data.ledgerOpeningDate ? formatDate(data.ledgerOpeningDate) : 'бүртгэгдээгүй'}
          </span>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <th className="px-3 py-2">Данс</th>
              <th className="w-40 px-3 py-2 text-right">Нөөцийн дүн</th>
              <th className="w-40 px-3 py-2 text-right">Санхүүгийн дүн</th>
              <th className="w-40 px-3 py-2 text-right">Зөрүү</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.reconciliation.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                  Тулгах данс алга
                </td>
              </tr>
            )}
            {data.reconciliation.map((r) => {
              const diff = Number(r.difference) !== 0;
              return (
                <tr key={r.account.id} className={diff ? 'bg-red-50' : undefined}>
                  <td className="px-3 py-1.5">
                    <span className="font-mono text-xs text-slate-500">{r.account.code}</span> {r.account.name}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={r.stockAmount} />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={r.ledgerAmount} />
                  </td>
                  <td className={`px-3 py-1.5 text-right font-semibold ${diff ? 'text-red-700' : 'text-slate-400'}`}>
                    <Amount value={r.difference} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Card className="mt-4 overflow-x-auto">
        <h2 className="px-4 py-3 text-sm font-semibold text-slate-800">Эхний үлдэгдлийн баримтууд</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <th className="px-3 py-2">Дугаар</th>
              <th className="px-3 py-2">Огноо</th>
              <th className="px-3 py-2">Агуулах</th>
              <th className="w-36 px-3 py-2 text-right">Нийт дүн</th>
              <th className="px-3 py-2">Төлөв</th>
              <th className="w-28 px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.documents.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                  Эхний үлдэгдлийн баримт алга
                </td>
              </tr>
            )}
            {data.documents.map((d) => (
              <tr key={d.id}>
                <td className="px-3 py-1.5 font-mono text-xs">
                  <Link to={`/inventory/documents/${d.id}`} className="text-blue-700 hover:underline">
                    {d.number ?? '—'}
                  </Link>
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">{formatDate(d.date)}</td>
                <td className="px-3 py-1.5">{d.warehouse.name}</td>
                <td className="px-3 py-1.5 text-right">{d.totalAmount !== null && <Amount value={d.totalAmount} />}</td>
                <td className="px-3 py-1.5">
                  <InvStatusBadge status={d.status} />
                </td>
                <td className="px-3 py-1.5 text-right">
                  {canEdit && d.status === 'posted' && (
                    <Button size="sm" variant="danger" icon={<Ban className="size-3.5" />} onClick={() => setCancelDoc(d)}>
                      Цуцлах
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {canEdit && <OpeningForm key={data.ledgerOpeningDate ?? 'none'} ledgerOpeningDate={data.ledgerOpeningDate} />}
      {cancelDoc && <CancelDialog doc={cancelDoc} onClose={() => setCancelDoc(null)} />}
    </div>
  );
}
