import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, Pencil, Send, Trash } from 'lucide-react';
import { InventoryDocumentTypeLabel, formatMoney, type InventoryDocument } from '@sanhuu/shared';
import {
  useCancelInventoryDocument,
  useCurrentCompany,
  useDeleteInventoryDocument,
  useInventoryDocument,
  usePostInventoryDocument,
} from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { InvStatusBadge, InvTypeBadge, OpeningBadge, Qty } from '@/components/inventory';
import { invoicePath } from '@/lib/invoicing';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, Input, LinkButton, Modal, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDate, formatDateTime, isValidIsoDate, today } from '@/lib/dates';
import { formatUnitCost } from '@/lib/inventory';
import { canWriteInvoicing } from '@/lib/permissions';

function InfoItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

export function CancelDialog({ doc, onClose }: { doc: Pick<InventoryDocument, 'id' | 'date' | 'number' | 'isOpening'>; onClose: () => void }) {
  const cancel = useCancelInventoryDocument();
  const toast = useToast();
  const [date, setDate] = useState(today() >= doc.date ? today() : doc.date);
  const [reason, setReason] = useState('');
  const dateError = !isValidIsoDate(date) ? 'Огноо буруу байна' : date < doc.date ? 'Цуцлах огноо баримтын огнооноос өмнө байж болохгүй' : null;

  const submit = async () => {
    if (dateError) return;
    try {
      await cancel.mutateAsync({ id: doc.id, input: { date, reason: reason.trim() } });
      toast.success(`${doc.number} баримт цуцлагдлаа`);
      onClose();
    } catch {
      /* cancel.error */
    }
  };

  return (
    <Modal
      open
      onClose={cancel.isPending ? () => {} : onClose}
      title="Баримт цуцлах"
      footer={
        <>
          <Button onClick={onClose} disabled={cancel.isPending}>
            Болих
          </Button>
          <Button variant="danger" icon={<Ban className="size-4" />} loading={cancel.isPending} disabled={!!dateError} onClick={() => void submit()}>
            Цуцлах
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-sm text-slate-600">
          <b className="font-mono">{doc.number}</b> баримтын нөөцийн хөдөлгөөн урвуугаар хийгдэж{doc.isOpening ? '' : ', журналын бичилт сторно болно'}. Зөвхөн сүүлийн
          хөдөлгөөнтэй баримтыг цуцлах боломжтой.
        </p>
        <Field label="Цуцлах огноо" htmlFor="inv-cancel-date" required error={dateError ?? undefined}>
          <Input id="inv-cancel-date" type="date" value={date} min={doc.date} invalid={!!dateError} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </Field>
        <Field label="Шалтгаан" htmlFor="inv-cancel-reason">
          <Input id="inv-cancel-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorAlert error={cancel.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function InventoryDocumentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: doc, isLoading, error, refetch } = useInventoryDocument(id);
  const post = usePostInventoryDocument();
  const del = useDeleteInventoryDocument();
  const [dialog, setDialog] = useState<'post' | 'delete' | 'cancel' | null>(null);

  if (isLoading) return <PageLoader />;
  if (error || !doc) return <ErrorAlert error={error ?? 'Баримт олдсонгүй'} onRetry={() => void refetch()} />;

  const isAdj = doc.type === 'adjustment';
  const isReceipt = doc.type === 'receipt';
  const posted = doc.status !== 'draft';

  const doPost = async () => {
    try {
      const p = await post.mutateAsync(doc.id);
      toast.success(`Баримт батлагдлаа: ${p.number ?? ''}`);
      setDialog(null);
    } catch {
      /* dialog дотор */
    }
  };
  const doDelete = async () => {
    try {
      await del.mutateAsync(doc.id);
      toast.success('Ноорог баримт устгагдлаа');
      navigate('/inventory/documents', { replace: true });
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {doc.number ? <span className="font-mono">{doc.number}</span> : `Ноорог: ${InventoryDocumentTypeLabel[doc.type].toLowerCase()}`}
            <InvStatusBadge status={doc.status} />
            {doc.isOpening && <OpeningBadge />}
          </span>
        }
        subtitle={doc.description}
        back={
          <Link to="/inventory/documents" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> Баримтын жагсаалт
          </Link>
        }
        actions={
          canEdit && !doc.sourceInvoice && (
            <>
              {doc.status === 'draft' && (
                <>
                  <Button
                    variant="danger" write
                    icon={<Trash className="size-4" />}
                    onClick={() => {
                      del.reset();
                      setDialog('delete');
                    }}
                  >
                    Устгах
                  </Button>
                  <LinkButton write to={`/inventory/documents/${doc.id}/edit`} icon={<Pencil className="size-4" />}>
                    Засах
                  </LinkButton>
                  <Button
                    variant="success" write
                    icon={<Send className="size-4" />}
                    onClick={() => {
                      post.reset();
                      setDialog('post');
                    }}
                  >
                    Батлах
                  </Button>
                </>
              )}
              {doc.status === 'posted' && (
                <Button write variant="danger" icon={<Ban className="size-4" />} onClick={() => setDialog('cancel')}>
                  Цуцлах
                </Button>
              )}
            </>
          )
        }
      />

      <Card className="p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {doc.sourceInvoice && (
            <InfoItem label="Нэхэмжлэх">
              <Link to={invoicePath(doc.sourceInvoice.kind, doc.sourceInvoice.id)} className="font-mono font-medium text-blue-700 hover:underline">
                {doc.sourceInvoice.number ?? 'Нэхэмжлэх харах'}
              </Link>
            </InfoItem>
          )}
          <InfoItem label="Огноо">{formatDate(doc.date)}</InfoItem>
          <InfoItem label="Төрөл">
            <InvTypeBadge type={doc.type} />
          </InfoItem>
          <InfoItem label={doc.type === 'transfer' ? 'Эх агуулах' : 'Агуулах'}>{`${doc.warehouse.code} · ${doc.warehouse.name}`}</InfoItem>
          <InfoItem label="Хүлээн авах агуулах">{doc.toWarehouse && `${doc.toWarehouse.code} · ${doc.toWarehouse.name}`}</InfoItem>
          <InfoItem label="Нийлүүлэгч">{doc.partner?.name}</InfoItem>
          <InfoItem label="Харьцсан данс">
            {doc.counterAccount && (
              <>
                <span className="font-mono text-xs">{doc.counterAccount.code}</span> {doc.counterAccount.name}
              </>
            )}
          </InfoItem>
          <InfoItem label="Нийт дүн">{doc.totalAmount !== null && <Amount value={doc.totalAmount} className="text-base font-semibold" />}</InfoItem>
          <InfoItem label="Журналын бичилт">
            {doc.journalEntryId ? (
              <Link to={`/journal/${doc.journalEntryId}`} className="font-medium text-blue-700 hover:underline">
                Бичилт харах
              </Link>
            ) : posted ? (
              <span className="text-slate-500">{doc.isOpening ? 'Бичилтгүй (эхний үлдэгдэл)' : doc.type === 'transfer' ? 'Бичилтгүй (шилжүүлэг)' : 'Бичилтгүй (дүн 0)'}</span>
            ) : null}
          </InfoItem>
          <InfoItem label="Сторно бичилт">
            {doc.reversalEntryId && (
              <Link to={`/journal/${doc.reversalEntryId}`} className="font-medium text-blue-700 hover:underline">
                Сторно бичилт харах
              </Link>
            )}
          </InfoItem>
          <InfoItem label="Батлагдсан">{formatDateTime(doc.postedAt)}</InfoItem>
          <InfoItem label="Цуцлагдсан">{formatDateTime(doc.cancelledAt)}</InfoItem>
        </dl>
        {doc.sourceInvoice && (
          <p className="mt-4 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
            Нэхэмжлэх: {doc.sourceInvoice.number ?? '—'}. Энэ баримт нэхэмжлэхээс автоматаар үүссэн тул энд засах, батлах, цуцлах боломжгүй — нэхэмжлэхээр удирдана. Нэхэмжлэхийг цуцлахад хамт цуцлагдана.
          </p>
        )}
        {doc.status === 'draft' && (
          <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Ноорог баримт нөөц, тайланд тусахгүй. Батлахад дугаар олгогдож, өртөг тооцогдон, журналын бичилт үүснэ.
          </p>
        )}
      </Card>

      <Card className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <th className="w-10 px-3 py-2">№</th>
              <th className="px-3 py-2">Бараа</th>
              <th className="w-16 px-3 py-2">Нэгж</th>
              {isAdj && <th className="w-28 px-3 py-2 text-right">Системийн үлдэгдэл</th>}
              {isAdj && <th className="w-28 px-3 py-2 text-right">Тоолсон</th>}
              <th className="w-28 px-3 py-2 text-right">{isAdj ? 'Зөрүү' : 'Тоо хэмжээ'}</th>
              <th className="w-32 px-3 py-2 text-right">Нэгж өртөг</th>
              <th className="w-32 px-3 py-2 text-right">Дүн</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {doc.lines.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-1.5 text-xs text-slate-400">{l.lineNo}</td>
                <td className="px-3 py-1.5">
                  <span className="font-mono text-xs text-slate-500">{l.itemCode}</span> {l.itemName}
                </td>
                <td className="px-3 py-1.5">{l.unit}</td>
                {isAdj && (
                  <td className="px-3 py-1.5 text-right">
                    <Qty value={l.systemQuantity} />
                  </td>
                )}
                {isAdj && (
                  <td className="px-3 py-1.5 text-right">
                    <Qty value={l.countedQuantity} />
                  </td>
                )}
                <td className="px-3 py-1.5 text-right">{isAdj && !posted ? '' : <Qty value={l.quantity} />}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{l.unitCost ? formatUnitCost(l.unitCost) : ''}</td>
                <td className="px-3 py-1.5 text-right">{l.amount !== null && <Amount value={l.amount} />}</td>
              </tr>
            ))}
          </tbody>
          {doc.totalAmount !== null && (isReceipt || posted) && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={isAdj ? 7 : 5} className="px-3 py-2 text-right text-xs text-slate-600">
                  Нийт дүн
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatMoney(doc.totalAmount)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </Card>

      <ConfirmDialog
        open={dialog === 'post'}
        title="Баримт батлах"
        confirmLabel="Батлах"
        tone="success"
        loading={post.isPending}
        error={post.error}
        onConfirm={() => void doPost()}
        onClose={() => setDialog(null)}
      >
        <p>{InventoryDocumentTypeLabel[doc.type]}-ийг батлах уу? Дугаар олгогдож, өртөг тооцогдон, журналын бичилт үүснэ.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'delete'}
        title="Ноорог баримт устгах"
        confirmLabel="Устгах"
        tone="danger"
        loading={del.isPending}
        error={del.error}
        onConfirm={() => void doDelete()}
        onClose={() => setDialog(null)}
      >
        <p>Ноорог баримтыг устгах уу? Энэ үйлдлийг буцаах боломжгүй.</p>
      </ConfirmDialog>

      {dialog === 'cancel' && <CancelDialog doc={doc} onClose={() => setDialog(null)} />}
    </div>
  );
}
