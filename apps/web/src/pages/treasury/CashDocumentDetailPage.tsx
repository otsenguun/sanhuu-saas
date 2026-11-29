import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, Pencil, Printer, Send, Trash } from 'lucide-react';
import { CashDocTypeLabel, formatMoney, type CashDocument } from '@sanhuu/shared';
import {
  useCancelCashDocument,
  useCashDocument,
  useCurrentCompany,
  useDeleteCashDocument,
  useJournalEntry,
  usePostCashDocument,
  useTransactionTemplates,
} from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { CashDocStatusBadge, CashDocTypeBadge, CashKindBadge } from '@/components/treasury';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, Input, LinkButton, Modal, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDate, formatDateTime, isValidIsoDate, today } from '@/lib/dates';
import { canWriteTreasury } from '@/lib/permissions';

function InfoItem({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

function CancelDialog({ doc, onClose }: { doc: CashDocument; onClose: () => void }) {
  const cancel = useCancelCashDocument();
  const toast = useToast();
  const [date, setDate] = useState(today() >= doc.date ? today() : doc.date);
  const [reason, setReason] = useState('');
  const dateError = !isValidIsoDate(date)
    ? 'Огноо буруу байна'
    : date < doc.date
      ? 'Цуцлах огноо баримтын огнооноос өмнө байж болохгүй'
      : null;

  const submit = async () => {
    if (dateError) return;
    try {
      await cancel.mutateAsync({ id: doc.id, input: { date, ...(reason.trim() ? { reason: reason.trim() } : {}) } });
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
          <b className="font-mono">{doc.number}</b> баримтын журналын бичилт (<span className="font-mono">{doc.journalEntryNumber}</span>)
          сторно хийгдэж, баримт «Цуцлагдсан» төлөвт шилжинэ.
        </p>
        <Field label="Цуцлах огноо" htmlFor="cancel-date" required error={dateError ?? undefined}>
          <Input id="cancel-date" type="date" value={date} min={doc.date} invalid={!!dateError} onChange={(e) => setDate(e.target.value)} className="w-44" />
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

/** Хэвлэхэд зориулсан кассын (харилцахын) орлого / зарлагын ордер */
function CashOrderPrint({ doc, companyName }: { doc: CashDocument; companyName: string }) {
  const receipt = doc.type === 'receipt';
  const title = `${doc.kind === 'cash' ? 'КАССЫН' : 'ХАРИЛЦАХЫН'} ${receipt ? 'ОРЛОГЫН' : 'ЗАРЛАГЫН'} ${doc.kind === 'cash' ? 'ОРДЕР' : 'БАРИМТ'}`;
  const counter = `${doc.counterAccountCode} ${doc.counterAccountName}`;
  const row = (label: string, value: ReactNode) => (
    <tr>
      <td className="w-56 border border-slate-400 px-2 py-1.5 align-top text-slate-600">{label}</td>
      <td className="border border-slate-400 px-2 py-1.5">{value}</td>
    </tr>
  );
  return (
    <div className="print-portrait hidden text-[12px] text-black print:block">
      <div className="flex items-start justify-between">
        <div className="font-medium">{companyName}</div>
        <div className="text-right text-[11px]">{doc.cashBankAccountName}</div>
      </div>
      <h1 className="mt-4 text-center text-base font-bold tracking-wide">{title}</h1>
      <div className="mt-1 text-center">
        № <span className="font-mono font-semibold">{doc.number}</span> · {formatDate(doc.date)}
      </div>
      <table className="mt-4 w-full border-collapse">
        <tbody>
          {row('Дебет данс', receipt ? `${doc.cashBankAccountName}` : counter)}
          {row('Кредит данс', receipt ? counter : `${doc.cashBankAccountName}`)}
          {row(receipt ? 'Хэнээс (тушаасан)' : 'Хэнд (хүлээн авсан)', [doc.personName, doc.partnerName].filter(Boolean).join(' · ') || ' ')}
          {row('Гүйлгээний утга', doc.description)}
          {row('Дүн', <b className="tabular-nums">{formatMoney(doc.amount)} төгрөг</b>)}
          {row('Дүн (үсгээр)', <span className="inline-block h-5" />)}
          {row('Журналын бичилт', <span className="font-mono">{doc.journalEntryNumber}</span>)}
        </tbody>
      </table>
      <div className="mt-10 grid grid-cols-2 gap-x-10 gap-y-8">
        <div>Ерөнхий нягтлан бодогч: ____________________</div>
        <div>Кассчин: ____________________</div>
        <div>{receipt ? 'Тушаасан' : 'Хүлээн авсан'}: ____________________</div>
        <div>Огноо: ____________________</div>
      </div>
    </div>
  );
}

export function CashDocumentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const canEdit = canWriteTreasury(company?.role);
  const { data: doc, isLoading, error, refetch } = useCashDocument(id);
  const { data: templates } = useTransactionTemplates();
  const entryQ = useJournalEntry(doc?.journalEntryId ?? undefined);
  const post = usePostCashDocument();
  const del = useDeleteCashDocument();
  const [dialog, setDialog] = useState<'post' | 'delete' | 'cancel' | null>(null);

  if (isLoading) return <PageLoader />;
  if (error || !doc) return <ErrorAlert error={error ?? 'Баримт олдсонгүй'} onRetry={() => void refetch()} />;

  const template = templates?.find((t) => t.id === doc.templateId);
  const reversalId = entryQ.data?.reversedById ?? null;

  const doPost = async () => {
    try {
      const posted = await post.mutateAsync(doc.id);
      toast.success(`Баримт батлагдлаа: ${posted.number ?? ''}`);
      setDialog(null);
    } catch {
      /* dialog дотор */
    }
  };

  const doDelete = async () => {
    try {
      await del.mutateAsync(doc.id);
      toast.success('Ноорог баримт устгагдлаа');
      navigate('/treasury/documents', { replace: true });
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <div className="max-w-5xl">
      <div className="print:hidden">
        <PageHeader
          title={
            <span className="flex flex-wrap items-center gap-3">
              {doc.number ? <span className="font-mono">{doc.number}</span> : `Ноорог ${CashDocTypeLabel[doc.type].toLowerCase()}ын баримт`}
              <CashDocStatusBadge status={doc.status} />
            </span>
          }
          subtitle={doc.description}
          back={
            <Link to="/treasury/documents" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
              <ArrowLeft className="size-3.5" /> Мөнгөн баримтын жагсаалт
            </Link>
          }
          actions={
            <>
              {doc.status === 'draft' && canEdit && (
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
                  <LinkButton to={`/treasury/documents/${doc.id}/edit`} icon={<Pencil className="size-4" />}>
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
              {doc.status === 'posted' && (
                <>
                  <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
                    {doc.kind === 'cash' ? 'Ордер хэвлэх' : 'Хэвлэх'}
                  </Button>
                  {canEdit && (
                    <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setDialog('cancel')}>
                      Цуцлах
                    </Button>
                  )}
                </>
              )}
            </>
          }
        />

        <Card className="p-4">
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <InfoItem label="Огноо">{formatDate(doc.date)}</InfoItem>
            <InfoItem label="Төрөл">
              <span className="flex flex-wrap gap-1">
                <CashDocTypeBadge type={doc.type} />
                <CashKindBadge kind={doc.kind} />
              </span>
            </InfoItem>
            <InfoItem label="Касс / харилцах">{doc.cashBankAccountName}</InfoItem>
            <InfoItem label="Дүн">
              <Amount value={doc.amount} className="text-base font-semibold" />
            </InfoItem>
            <InfoItem label="Харьцсан данс">
              <span className="font-mono text-xs">{doc.counterAccountCode}</span> {doc.counterAccountName}
            </InfoItem>
            <InfoItem label="Харилцагч">{doc.partnerName}</InfoItem>
            <InfoItem label={doc.type === 'receipt' ? 'Тушаасан хүн' : 'Хүлээн авсан хүн'}>{doc.personName}</InfoItem>
            <InfoItem label="Загвар">{template && `${template.code} · ${template.name}`}</InfoItem>
            <InfoItem label="Журналын бичилт">
              {doc.journalEntryId && (
                <Link to={`/journal/${doc.journalEntryId}`} className="font-mono font-medium text-blue-700 hover:underline">
                  {doc.journalEntryNumber ?? 'Бичилт харах'}
                </Link>
              )}
            </InfoItem>
            <InfoItem label="Сторно бичилт">
              {reversalId && (
                <Link to={`/journal/${reversalId}`} className="font-medium text-blue-700 hover:underline">
                  Сторно бичилтийг харах
                </Link>
              )}
            </InfoItem>
            <InfoItem label="Үүсгэсэн">{formatDateTime(doc.createdAt)}</InfoItem>
          </dl>
          {doc.status === 'draft' && (
            <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Ноорог баримт дэвтэр, тайланд тусахгүй. Батлахад дугаар олгогдож, журналын бичилт үүснэ.
            </p>
          )}
        </Card>
      </div>

      {doc.status === 'posted' && <CashOrderPrint doc={doc} companyName={company?.name ?? ''} />}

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
        <p>
          <b>{formatMoney(doc.amount)}</b> төгрөгийн {CashDocTypeLabel[doc.type].toLowerCase()}ын баримтыг батлах уу? Дугаар олгогдож, журналын
          бичилт үүснэ.
        </p>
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
        <p>«{doc.description}» ноорог баримтыг устгах уу? Энэ үйлдлийг буцаах боломжгүй.</p>
      </ConfirmDialog>

      {dialog === 'cancel' && <CancelDialog doc={doc} onClose={() => setDialog(null)} />}
    </div>
  );
}
