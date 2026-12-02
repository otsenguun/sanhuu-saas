import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, HandCoins, Pencil, Printer, Send, Trash, X } from 'lucide-react';
import Decimal from 'decimal.js';
import {
  InvoiceKindLabel,
  VatTreatmentLabel,
  formatMoney,
  type Invoice,
  type InvoiceKind,
  type PaymentAllocation,
  type UnallocatedPayment,
} from '@sanhuu/shared';
import {
  useCancelInvoice,
  useCreateAllocation,
  useCurrentCompany,
  useDeleteAllocation,
  useDeleteInvoice,
  useInvoice,
  usePartner,
  usePostInvoice,
  useUnallocatedPayments,
} from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { InvoiceStatusBadge, PaymentStatusBadge } from '@/components/invoicing';
import { invoiceListPath, isOverdue } from '@/lib/invoicing';
import { InvoiceEbarimtCard } from './InvoiceEbarimtCard';
import { InvStatusBadge } from '@/components/inventory';
import { CashDocStatusBadge } from '@/components/treasury';
import { MoneyInput } from '@/components/MoneyInput';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, Input, LinkButton, Modal, PageHeader, PageLoader, Badge } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { maxAllocation } from '@/lib/invoice-calc';
import { moneyFieldClass } from '@/lib/form-styles';
import { parseMoneyInput } from '@/lib/money-input';
import { formatDate, formatDateTime, isValidIsoDate, today } from '@/lib/dates';
import { canWriteInvoicing } from '@/lib/permissions';
import { cn } from '@/lib/cn';

export const SalesInvoiceDetailPage = () => <InvoiceDetailPage kind="sales" />;
export const PurchaseInvoiceDetailPage = () => <InvoiceDetailPage kind="purchase" />;

function InfoItem({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

function CancelDialog({ kind, inv, onClose }: { kind: InvoiceKind; inv: Invoice; onClose: () => void }) {
  const cancel = useCancelInvoice(kind);
  const toast = useToast();
  const [date, setDate] = useState(today() >= inv.date ? today() : inv.date);
  const [reason, setReason] = useState('');
  const dateError = !isValidIsoDate(date) ? 'Огноо буруу байна' : date < inv.date ? 'Цуцлах огноо нэхэмжлэхийн огнооноос өмнө байж болохгүй' : null;
  const hasAllocations = inv.allocations.some((a) => a.isActive);

  const submit = async () => {
    if (dateError) return;
    try {
      await cancel.mutateAsync({ id: inv.id, input: { date, ...(reason.trim() ? { reason: reason.trim() } : {}) } });
      toast.success(`${inv.number} нэхэмжлэх цуцлагдлаа`);
      onClose();
    } catch {
      /* cancel.error */
    }
  };

  return (
    <Modal
      open
      onClose={cancel.isPending ? () => {} : onClose}
      title="Нэхэмжлэх цуцлах"
      footer={
        <>
          <Button onClick={onClose} disabled={cancel.isPending}>
            Болих
          </Button>
          <Button
            variant="danger"
            icon={<Ban className="size-4" />}
            loading={cancel.isPending}
            disabled={!!dateError || hasAllocations}
            onClick={() => void submit()}
          >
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
          <b className="font-mono">{inv.number}</b> нэхэмжлэхийн журналын бичилт (<span className="font-mono">{inv.journalEntryNumber}</span>) сторно
          хийгдэж, нэхэмжлэх «Цуцлагдсан» төлөвт шилжинэ.
        </p>
        {inv.inventoryDocument && (
          <p className="text-sm text-slate-600">
            Холбогдсон бараа материалын баримт (<span className="font-mono">{inv.inventoryDocument.number ?? 'ноорог'}</span>) мөн хамт цуцлагдаж, нөөц буцаан тусна. Хойно нь өөр хөдөлгөөн байвал цуцлах боломжгүй.
          </p>
        )}
        {hasAllocations && (
          <ErrorAlert error="Төлбөрийн тулгалттай нэхэмжлэхийг цуцлах боломжгүй. Эхлээд тулгалтыг хасна уу." />
        )}
        <Field label="Цуцлах огноо" htmlFor="cancel-date" required error={dateError ?? undefined}>
          <Input id="cancel-date" type="date" value={date} min={inv.date} invalid={!!dateError} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </Field>
        <Field label="Шалтгаан" htmlFor="cancel-reason">
          <Input id="cancel-reason" value={reason} maxLength={500} placeholder="Жишээ: Дүн буруу бичигдсэн" onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorAlert error={cancel.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Төлбөр тулгах: харилцагчийн тулгагдаагүй орлого/зарлагын баримтаас сонгоно */
function AllocationDialog({ kind, inv, onClose }: { kind: InvoiceKind; inv: Invoice; onClose: () => void }) {
  const toast = useToast();
  const create = useCreateAllocation();
  const q = useUnallocatedPayments({ partnerId: inv.partnerId, kind });
  const payments = useMemo(
    () => (q.data ?? []).filter((p) => !inv.partyAccountId || p.counterAccountId === inv.partyAccountId),
    [q.data, inv.partyAccountId],
  );
  const hiddenCount = (q.data?.length ?? 0) - payments.length;
  const [selected, setSelected] = useState<UnallocatedPayment | null>(null);
  const [amount, setAmount] = useState('');

  const pick = (p: UnallocatedPayment) => {
    setSelected(p);
    setAmount(maxAllocation(p.unallocatedAmount, inv.outstanding));
  };
  const limit = selected ? new Decimal(maxAllocation(selected.unallocatedAmount, inv.outstanding)) : new Decimal(0);
  const amt = parseMoneyInput(amount);
  const amountError = !selected
    ? null
    : amt.lte(0)
      ? 'Дүн 0-ээс их байна'
      : amt.gt(selected.unallocatedAmount)
        ? `Баримтын тулгагдаагүй үлдэгдэл ${formatMoney(selected.unallocatedAmount)}-аас их байна`
        : amt.gt(inv.outstanding)
          ? `Нэхэмжлэхийн үлдэгдэл ${formatMoney(inv.outstanding)}-аас их байна`
          : null;

  const submit = async () => {
    if (!selected || amountError) return;
    try {
      await create.mutateAsync({ cashDocumentId: selected.cashDocumentId, invoiceId: inv.id, amount: amt.toFixed(2) });
      toast.success('Төлбөр тулгагдлаа');
      onClose();
    } catch {
      /* create.error */
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={create.isPending ? () => {} : onClose}
      title="Төлбөр тулгах"
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Болих
          </Button>
          <Button variant="primary" icon={<HandCoins className="size-4" />} loading={create.isPending} disabled={!selected || !!amountError} onClick={() => void submit()}>
            Тулгах
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">
          <b>{inv.partnerName}</b> харилцагчийн {kind === 'sales' ? 'орлогын' : 'зарлагын'} баримтаас сонгоно уу. Нэхэмжлэхийн үлдэгдэл:{' '}
          <b>{formatMoney(inv.outstanding)}</b>
        </p>
        {q.isLoading ? (
          <PageLoader />
        ) : q.error ? (
          <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
        ) : payments.length === 0 ? (
          <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-4 text-center text-slate-500">
            Тулгах боломжтой {kind === 'sales' ? 'орлогын' : 'зарлагын'} баримт алга. Мөнгөн баримтад энэ харилцагчийг, харьцсан дансанд{' '}
            {kind === 'sales' ? 'авлагын' : 'өглөгийн'} дансыг сонгоод батална уу.
            {hiddenCount > 0 && ` (Өөр дансны баримт ${hiddenCount} нуугдсан)`}
          </p>
        ) : (
          <div className="max-h-64 overflow-auto rounded-md border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <tr>
                  <th className="w-8 px-2 py-1.5" />
                  <th className="px-2 py-1.5">Огноо</th>
                  <th className="px-2 py-1.5">Дугаар</th>
                  <th className="px-2 py-1.5">Касс / харилцах</th>
                  <th className="px-2 py-1.5 text-right">Дүн</th>
                  <th className="px-2 py-1.5 text-right">Тулгагдаагүй</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr
                    key={p.cashDocumentId}
                    onClick={() => pick(p)}
                    className={cn('cursor-pointer hover:bg-blue-50/50', selected?.cashDocumentId === p.cashDocumentId && 'bg-blue-50')}
                  >
                    <td className="px-2 py-1.5">
                      <input
                        type="radio"
                        name="payment"
                        checked={selected?.cashDocumentId === p.cashDocumentId}
                        onChange={() => pick(p)}
                        aria-label={`${p.number} баримт сонгох`}
                      />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">{formatDate(p.date)}</td>
                    <td className="px-2 py-1.5 font-mono text-xs">{p.number}</td>
                    <td className="px-2 py-1.5">{p.cashBankAccountName}</td>
                    <td className="px-2 py-1.5 text-right">
                      <Amount value={p.amount} />
                    </td>
                    <td className="px-2 py-1.5 text-right font-medium">
                      <Amount value={p.unallocatedAmount} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {selected && (
          <Field label="Тулгах дүн" htmlFor="alloc-amount" required error={amountError ?? undefined} hint={`Дээд хязгаар: ${formatMoney(limit)}`}>
            <MoneyInput
              id="alloc-amount"
              value={amount}
              invalid={!!amountError}
              className={moneyFieldClass(!!amountError, 'w-48')}
              onValueChange={setAmount}
            />
          </Field>
        )}
        <ErrorAlert error={create.error} />
      </div>
    </Modal>
  );
}

function AllocationRow({ a, canEdit, onRemove }: { a: PaymentAllocation; canEdit: boolean; onRemove: (a: PaymentAllocation) => void }) {
  return (
    <tr className={cn(!a.isActive && 'text-slate-400')}>
      <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(a.cashDocumentDate)}</td>
      <td className="px-3 py-1.5 font-mono text-xs">
        <Link to={`/treasury/documents/${a.cashDocumentId}`} className="text-blue-700 hover:underline">
          {a.cashDocumentNumber}
        </Link>
      </td>
      <td className="px-3 py-1.5">
        <span className="flex flex-wrap gap-1">
          <CashDocStatusBadge status={a.cashDocumentStatus} />
          {!a.isActive && <Badge tone="gray">Тооцогдохгүй</Badge>}
        </span>
      </td>
      <td className="px-3 py-1.5 text-right">
        <Amount value={a.amount} />
      </td>
      <td className="w-10 px-3 py-1.5 text-right">
        {canEdit && (
          <button
            type="button"
            aria-label="Тулгалт хасах"
            title="Тулгалт хасах"
            onClick={() => onRemove(a)}
            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
          >
            <X className="size-4" />
          </button>
        )}
      </td>
    </tr>
  );
}

/** Хэвлэхэд зориулсан нэхэмжлэх (компани, харилцагчийн мэдээлэл, дүнгийн нийлбэр) */
function InvoicePrint({ inv, company }: { inv: Invoice; company: { name: string; registrationNumber: string; isVatPayer: boolean } | null }) {
  const partnerQ = usePartner(inv.partnerId);
  const partner = partnerQ.data;
  const sales = inv.kind === 'sales';
  const party = (title: string, name: string, reg: string | null, extra?: ReactNode) => (
    <div className="flex-1 border border-slate-400 p-2">
      <div className="text-[10px] text-slate-600">{title}</div>
      <div className="font-semibold">{name}</div>
      <div>Регистр: {reg ?? '—'}</div>
      {extra}
    </div>
  );
  return (
    <div className="print-portrait hidden text-[12px] text-black print:block">
      <h1 className="text-center text-base font-bold tracking-wide uppercase">{InvoiceKindLabel[inv.kind]}</h1>
      <div className="mt-1 text-center">
        № <span className="font-mono font-semibold">{inv.number}</span> · {formatDate(inv.date)}
        {inv.status === 'cancelled' && <span className="ml-2 font-bold text-red-700">ЦУЦЛАГДСАН</span>}
      </div>
      <div className="mt-4 flex gap-3">
        {party(
          sales ? 'Борлуулагч' : 'Хүлээн авагч (худалдан авагч)',
          company?.name ?? '',
          company?.registrationNumber ?? null,
          <div>{company?.isVatPayer ? 'НӨАТ төлөгч' : 'НӨАТ төлөгч биш'}</div>,
        )}
        {party(
          sales ? 'Худалдан авагч' : 'Нийлүүлэгч',
          inv.partnerName,
          inv.partnerRegistrationNumber,
          <>
            {partner?.address && <div>Хаяг: {partner.address}</div>}
            {partner?.phone && <div>Утас: {partner.phone}</div>}
          </>,
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-8">
        <span>Төлөх хугацаа: <b>{formatDate(inv.dueDate)}</b></span>
        {inv.reference && <span>Лавлагаа: {inv.reference}</span>}
        {inv.supplierInvoiceNumber && <span>Нийлүүлэгчийн нэхэмжлэх №: {inv.supplierInvoiceNumber}</span>}
      </div>
      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="bg-slate-100">
            {['№', 'Бараа, үйлчилгээний нэр', 'Тоо', 'Нэгжийн үнэ', 'НӨАТ %', 'Цэвэр дүн', 'НӨАТ', 'Нийт дүн'].map((h, i) => (
              <th key={h} className={cn('border border-slate-400 px-1.5 py-1 font-medium', i >= 2 ? 'text-right' : 'text-left')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l) => (
            <tr key={l.id}>
              <td className="border border-slate-400 px-1.5 py-1">{l.lineNo}</td>
              <td className="border border-slate-400 px-1.5 py-1">{l.description}</td>
              <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{l.quantity}</td>
              <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{formatMoney(l.unitPrice)}</td>
              <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{new Decimal(l.vatRate).toString()}%</td>
              <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{formatMoney(l.netAmount)}</td>
              <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{formatMoney(l.vatAmount)}</td>
              <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{formatMoney(l.totalAmount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td colSpan={5} className="border border-slate-400 px-1.5 py-1 text-right">
              Нийт дүн
            </td>
            <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{formatMoney(inv.netAmount)}</td>
            <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{formatMoney(inv.vatAmount)}</td>
            <td className="border border-slate-400 px-1.5 py-1 text-right tabular-nums">{formatMoney(inv.totalAmount)}</td>
          </tr>
        </tfoot>
      </table>
      <div className="mt-3 text-right">
        Төлөх дүн: <b className="tabular-nums">{formatMoney(inv.totalAmount)} төгрөг</b>
      </div>
      {inv.description && <div className="mt-2">Тэмдэглэл: {inv.description}</div>}
      <div className="mt-10 grid grid-cols-2 gap-x-10 gap-y-8">
        <div>Ерөнхий нягтлан бодогч: ____________________</div>
        <div>Захирал: ____________________</div>
      </div>
    </div>
  );
}

function InvoiceDetailPage({ kind }: { kind: InvoiceKind }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: inv, isLoading, error, refetch } = useInvoice(kind, id);
  const post = usePostInvoice(kind);
  const del = useDeleteInvoice(kind);
  const delAlloc = useDeleteAllocation();
  const [dialog, setDialog] = useState<'post' | 'delete' | 'cancel' | 'allocate' | null>(null);
  const [removing, setRemoving] = useState<PaymentAllocation | null>(null);
  const base = invoiceListPath(kind);
  const sales = kind === 'sales';

  if (isLoading) return <PageLoader />;
  if (error || !inv) return <ErrorAlert error={error ?? 'Нэхэмжлэх олдсонгүй'} onRetry={() => void refetch()} />;

  const overdue = isOverdue(inv, today());
  const outstanding = new Decimal(inv.outstanding);

  const doPost = async () => {
    try {
      const posted = await post.mutateAsync(inv.id);
      toast.success(`Нэхэмжлэх батлагдлаа: ${posted.number ?? ''}`);
      setDialog(null);
    } catch {
      /* dialog дотор */
    }
  };
  const doDelete = async () => {
    try {
      await del.mutateAsync(inv.id);
      toast.success('Ноорог нэхэмжлэх устгагдлаа');
      navigate(base, { replace: true });
    } catch {
      /* dialog дотор */
    }
  };
  const doRemove = async () => {
    if (!removing) return;
    try {
      await delAlloc.mutateAsync(removing.id);
      toast.success('Тулгалт хасагдлаа');
      setRemoving(null);
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <div className="max-w-6xl">
      <div className="print:hidden">
        <PageHeader
          title={
            <span className="flex flex-wrap items-center gap-3">
              {inv.number ? <span className="font-mono">{inv.number}</span> : `Ноорог ${InvoiceKindLabel[kind].toLowerCase()}`}
              <InvoiceStatusBadge status={inv.status} />
              <PaymentStatusBadge status={inv.paymentStatus} invoiceStatus={inv.status} />
              {overdue && <Badge tone="red">Хугацаа хэтэрсэн</Badge>}
            </span>
          }
          subtitle={inv.partnerName}
          back={
            <Link to={base} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
              <ArrowLeft className="size-3.5" /> {InvoiceKindLabel[kind]} жагсаалт
            </Link>
          }
          actions={
            <>
              {inv.status === 'draft' && canEdit && (
                <>
                  <Button
                    variant="danger"
                    icon={<Trash className="size-4" />}
                    onClick={() => {
                      del.reset();
                      setDialog('delete');
                    }}
                  >
                    Устгах
                  </Button>
                  <LinkButton to={`${base}/${inv.id}/edit`} icon={<Pencil className="size-4" />}>
                    Засах
                  </LinkButton>
                  <Button
                    variant="success"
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
              {inv.status !== 'draft' && (
                <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
                  Хэвлэх
                </Button>
              )}
              {inv.status === 'posted' && canEdit && (
                <>
                  {outstanding.gt(0) && (
                    <Button variant="primary" icon={<HandCoins className="size-4" />} onClick={() => setDialog('allocate')}>
                      Төлбөр тулгах
                    </Button>
                  )}
                  <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setDialog('cancel')}>
                    Цуцлах
                  </Button>
                </>
              )}
            </>
          }
        />

        <Card className="p-4">
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <InfoItem label="Огноо">{formatDate(inv.date)}</InfoItem>
            <InfoItem label="Төлөх хугацаа">
              <span className={cn(overdue && 'font-medium text-red-700')}>{formatDate(inv.dueDate)}</span>
            </InfoItem>
            <InfoItem label={sales ? 'Худалдан авагч' : 'Нийлүүлэгч'}>
              {inv.partnerName}
              {inv.partnerRegistrationNumber && <span className="ml-1 font-mono text-xs text-slate-500">({inv.partnerRegistrationNumber})</span>}
            </InfoItem>
            <InfoItem label="Лавлагаа">{inv.reference}</InfoItem>
            {!sales && <InfoItem label="Нийлүүлэгчийн нэхэмжлэх №">{inv.supplierInvoiceNumber}</InfoItem>}
            <InfoItem label="Журналын бичилт">
              {inv.journalEntryId && (
                <Link to={`/journal/${inv.journalEntryId}`} className="font-mono font-medium text-blue-700 hover:underline">
                  {inv.journalEntryNumber ?? 'Бичилт харах'}
                </Link>
              )}
            </InfoItem>
            {inv.warehouse && (
              <InfoItem label="Агуулах">{`${inv.warehouse.code} · ${inv.warehouse.name}`}</InfoItem>
            )}
            {inv.inventoryDocument && (
              <InfoItem label="Бараа материалын баримт">
                <Link to={`/inventory/documents/${inv.inventoryDocument.id}`} className="font-mono font-medium text-blue-700 hover:underline">
                  {inv.inventoryDocument.number ?? 'Баримт харах'}
                </Link>{' '}
                <InvStatusBadge status={inv.inventoryDocument.status} />
              </InfoItem>
            )}
            <InfoItem label="Сторно бичилт">
              {inv.reversalEntryId && (
                <Link to={`/journal/${inv.reversalEntryId}`} className="font-medium text-blue-700 hover:underline">
                  Сторно бичилтийг харах
                </Link>
              )}
            </InfoItem>
            {inv.status === 'cancelled' && (
              <InfoItem label="Цуцалсан">
                {formatDate(inv.cancelDate)}
                {inv.cancelReason && <span className="text-slate-500"> — {inv.cancelReason}</span>}
              </InfoItem>
            )}
            <InfoItem label="Үүсгэсэн">{formatDateTime(inv.createdAt)}</InfoItem>
            {inv.description && <InfoItem label="Тэмдэглэл" className="col-span-2">{inv.description}</InfoItem>}
          </dl>
          {inv.status === 'draft' && (
            <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Ноорог нэхэмжлэх дэвтэр, тайланд тусахгүй. Батлахад дугаар олгогдож, журналын бичилт үүснэ.
            </p>
          )}
        </Card>

        <Card className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="w-10 px-3 py-2">№</th>
                <th className="px-3 py-2">Тайлбар</th>
                <th className="w-48 px-3 py-2">Данс</th>
                <th className="w-20 px-3 py-2 text-right">Тоо</th>
                <th className="w-28 px-3 py-2 text-right">Нэгжийн үнэ</th>
                <th className="w-40 px-3 py-2">НӨАТ</th>
                <th className="w-28 px-3 py-2 text-right">Цэвэр дүн</th>
                <th className="w-24 px-3 py-2 text-right">НӨАТ</th>
                <th className="w-28 px-3 py-2 text-right">Нийт</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {inv.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-1.5 text-slate-400">{l.lineNo}</td>
                  <td className="px-3 py-1.5">
                    {l.item && (
                      <span className="mr-1 font-mono text-xs text-slate-500">
                        {l.item.code} · {l.item.name}
                      </span>
                    )}
                    {l.description}
                  </td>
                  <td className="px-3 py-1.5 text-slate-600">
                    <span className="font-mono text-xs">{l.accountCode}</span> {l.accountName}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{l.quantity}</td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={l.unitPrice} />
                  </td>
                  <td className="px-3 py-1.5 text-slate-600">
                    {VatTreatmentLabel[l.vatTreatment]}
                    {l.vatTreatment === 'standard' && ` ${new Decimal(l.vatRate).toString()}%`}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={l.netAmount} />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={l.vatAmount} />
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium">
                    <Amount value={l.totalAmount} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={6} className="px-3 py-2 text-right text-xs text-slate-600">
                  Нийт дүн
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={inv.netAmount} />
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={inv.vatAmount} />
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={inv.totalAmount} />
                </td>
              </tr>
              {inv.status === 'posted' && (
                <>
                  <tr className="text-slate-600">
                    <td colSpan={8} className="px-3 py-1.5 text-right text-xs">
                      Төлөгдсөн
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={inv.paidAmount} />
                    </td>
                  </tr>
                  <tr className="font-semibold">
                    <td colSpan={8} className="px-3 py-1.5 text-right text-xs">
                      Үлдэгдэл
                    </td>
                    <td className={cn('px-3 py-1.5 text-right', overdue && 'text-red-700')}>
                      <Amount value={inv.outstanding} />
                    </td>
                  </tr>
                </>
              )}
            </tfoot>
          </table>
        </Card>

        {inv.status !== 'draft' && (
          <Card className="mt-4">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <h2 className="text-sm font-semibold text-slate-800">Төлбөрийн тулгалт</h2>
              {inv.status === 'posted' && canEdit && outstanding.gt(0) && (
                <Button size="sm" icon={<HandCoins className="size-3.5" />} onClick={() => setDialog('allocate')}>
                  Төлбөр тулгах
                </Button>
              )}
            </div>
            {inv.allocations.length === 0 ? (
              <p className="px-3 py-4 text-sm text-slate-500">Тулгагдсан төлбөр алга.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                    <th className="w-28 px-3 py-2">Огноо</th>
                    <th className="w-40 px-3 py-2">Мөнгөн баримт</th>
                    <th className="px-3 py-2">Төлөв</th>
                    <th className="w-36 px-3 py-2 text-right">Тулгасан дүн</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inv.allocations.map((a) => (
                    <AllocationRow key={a.id} a={a} canEdit={canEdit && inv.status === 'posted'} onRemove={(x) => {
                      delAlloc.reset();
                      setRemoving(x);
                    }} />
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        )}
        {sales && inv.status !== 'draft' && <InvoiceEbarimtCard inv={inv} canEdit={canEdit} />}
      </div>

      {inv.status !== 'draft' && <InvoicePrint inv={inv} company={company} />}

      <ConfirmDialog
        open={dialog === 'post'}
        title="Нэхэмжлэх батлах"
        confirmLabel="Батлах"
        tone="success"
        loading={post.isPending}
        error={post.error}
        onConfirm={() => void doPost()}
        onClose={() => setDialog(null)}
      >
        <p>
          <b>{formatMoney(inv.totalAmount)}</b> төгрөгийн нэхэмжлэхийг батлах уу? Дугаар олгогдож, журналын бичилт үүснэ.
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'delete'}
        title="Ноорог нэхэмжлэх устгах"
        confirmLabel="Устгах"
        tone="danger"
        loading={del.isPending}
        error={del.error}
        onConfirm={() => void doDelete()}
        onClose={() => setDialog(null)}
      >
        <p>Ноорог нэхэмжлэхийг устгах уу? Энэ үйлдлийг буцаах боломжгүй.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={!!removing}
        title="Тулгалт хасах"
        confirmLabel="Хасах"
        tone="danger"
        loading={delAlloc.isPending}
        error={delAlloc.error}
        onConfirm={() => void doRemove()}
        onClose={() => setRemoving(null)}
      >
        <p>
          {removing?.cashDocumentNumber} баримтын {removing && formatMoney(removing.amount)} төгрөгийн тулгалтыг хасах уу? Нэхэмжлэхийн үлдэгдэл
          нэмэгдэнэ.
        </p>
      </ConfirmDialog>

      {dialog === 'cancel' && <CancelDialog kind={kind} inv={inv} onClose={() => setDialog(null)} />}
      {dialog === 'allocate' && <AllocationDialog kind={kind} inv={inv} onClose={() => setDialog(null)} />}
    </div>
  );
}
