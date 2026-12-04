import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Pencil, RotateCcw, Send, Trash } from 'lucide-react';
import { formatMoney, sumMoney, type JournalEntry } from '@sanhuu/shared';
import {
  useCashDocuments,
  useDeleteJournalEntry,
  useInvoices,
  useJournalEntry,
  usePostJournalEntry,
  useReverseJournalEntry,
} from '@/api/hooks';
import { Amount, SourceBadge, StatusBadge } from '@/components/ledger';
import { invoiceKindFromNumber, invoicePath } from '@/lib/invoicing';
import { isSystemSource } from '@/lib/entry-source';
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorAlert,
  Field,
  InfoAlert,
  Input,
  LinkButton,
  Modal,
  PageHeader,
  PageLoader,
} from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDate, formatDateTime, isValidIsoDate, today } from '@/lib/dates';

function InfoItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

function ReverseDialog({ entry, open, onClose }: { entry: JournalEntry; open: boolean; onClose: () => void }) {
  const reverse = useReverseJournalEntry();
  const toast = useToast();
  const initialDate = today() >= entry.date ? today() : entry.date;
  const [date, setDate] = useState(initialDate);
  const [description, setDescription] = useState('');
  const dateError = !isValidIsoDate(date)
    ? 'Огноо буруу байна'
    : date < entry.date
      ? 'Буцаалтын огноо эх бичилтийн огнооноос өмнө байж болохгүй'
      : null;

  const submit = async () => {
    if (dateError) return;
    try {
      const rev = await reverse.mutateAsync({
        id: entry.id,
        input: { date, ...(description.trim() ? { description: description.trim() } : {}) },
      });
      toast.success(`Бичилт буцаагдлаа. Сторно бичилт: ${rev.number ?? ''}`);
      onClose();
    } catch {
      /* доор харуулна */
    }
  };

  return (
    <Modal
      open={open}
      onClose={reverse.isPending ? () => {} : onClose}
      title="Бичилт буцаах (сторно)"
      size="md"
      footer={
        <>
          <Button onClick={onClose} disabled={reverse.isPending}>
            Болих
          </Button>
          <Button variant="danger" icon={<RotateCcw className="size-4" />} loading={reverse.isPending} disabled={!!dateError} onClick={() => void submit()}>
            Буцаах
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
          <b className="font-mono">{entry.number}</b> бичилтийн дебит, кредитийг сольсон шинэ батлагдсан сторно бичилт үүснэ. Эх бичилт
          «Буцаагдсан» төлөвт шилжинэ.
        </p>
        <Field label="Буцаалтын огноо" htmlFor="reverse-date" required error={dateError ?? undefined}>
          <Input
            id="reverse-date"
            type="date"
            value={date}
            min={entry.date}
            invalid={!!dateError}
            onChange={(e) => setDate(e.target.value)}
            className="w-44"
          />
        </Field>
        <Field label="Тайлбар" htmlFor="reverse-description" hint="Хоосон орхивол автоматаар үүснэ">
          <Input
            id="reverse-description"
            value={description}
            maxLength={500}
            placeholder={`Сторно: ${entry.number} — ${entry.description}`}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <ErrorAlert error={reverse.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

const CASH_DOC_NUMBER = /^(КО|КЗ|БО|БЗ)-\d{4}-\d+$/;

/** Касс, харилцахаас үүссэн бичилт: журналаас засахгүй, эх баримт руу нь чиглүүлнэ */
const INVOICE_NUMBER = /(БН|ХН)-\d{4}-\d{6}/;

/** Нэхэмжлэхээс үүссэн бичилт: нэхэмжлэхийн дугаарыг лавлагаа/утгаас таньж, нэхэмжлэх рүү холбоно */
function InvoicingEntryNotice({ entry }: { entry: JournalEntry }) {
  const number = INVOICE_NUMBER.exec(entry.reference ?? '')?.[0] ?? INVOICE_NUMBER.exec(entry.description)?.[0] ?? null;
  const kind = invoiceKindFromNumber(number);
  const q = useInvoices(kind ?? 'sales', kind ? { search: number!, pageSize: 5 } : { pageSize: 1, page: 1 });
  const invoice = kind ? q.data?.items.find((i) => i.number === number) : undefined;
  return (
    <InfoAlert className="mb-4">
      {number ? (
        <>
          Энэ бичилт {entry.reversalOfId ? 'нэхэмжлэхийн цуцлалтаас' : 'нэхэмжлэхээс'}{' '}
          {invoice && kind ? (
            <Link to={invoicePath(kind, invoice.id)} className="font-mono font-medium underline hover:no-underline">
              {number}
            </Link>
          ) : (
            <span className="font-mono font-medium">{number}</span>
          )}{' '}
          автоматаар үүссэн тул журналаас засах, буцаах боломжгүй. Нэхэмжлэхийг цуцлах замаар буцаана.
        </>
      ) : (
        <>Энэ бичилт нэхэмжлэхээс автоматаар үүссэн тул журналаас засах, буцаах боломжгүй. Нэхэмжлэхийг цуцлах замаар буцаана.</>
      )}
    </InfoAlert>
  );
}

function TreasuryEntryNotice({ entry }: { entry: JournalEntry }) {
  const docNumber = entry.reference && CASH_DOC_NUMBER.test(entry.reference) ? entry.reference : null;
  // Гэрээнд бичилтээс баримтын id байхгүй тул тухайн өдрийн баримтуудаас дугаараар нь олно
  const docsQ = useCashDocuments(docNumber ? { from: entry.date, to: entry.date, pageSize: 200 } : { pageSize: 1, page: 1 });
  const doc = docNumber ? docsQ.data?.items.find((d) => d.number === docNumber) : undefined;
  return (
    <InfoAlert className="mb-4">
      {docNumber ? (
        <>
          Энэ бичилт мөнгөн баримтаас{' '}
          {doc ? (
            <Link to={`/treasury/documents/${doc.id}`} className="font-mono font-medium underline hover:no-underline">
              {docNumber}
            </Link>
          ) : (
            <span className="font-mono font-medium">{docNumber}</span>
          )}{' '}
          автоматаар үүссэн. Засах, буцаах бол тухайн баримтыг цуцална уу.
        </>
      ) : entry.reversalOfId ? (
        <>Энэ бол касс, харилцахын гүйлгээний сторно бичилт. Журналаас өөрчлөх боломжгүй.</>
      ) : (
        <>
          Энэ бичилт касс, харилцахын гүйлгээнээс (дотоод шилжүүлэг гэх мэт) үүссэн тул журналаас засах, буцаах боломжгүй. Шилжүүлгийг{' '}
          <Link to="/treasury/cash-book" className="font-medium underline hover:no-underline">
            Кассын дэвтэр
          </Link>{' '}
          -ээс буцаана.
        </>
      )}
    </InfoAlert>
  );
}

export function JournalEntryDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: entry, isLoading, error, refetch } = useJournalEntry(id);
  const post = usePostJournalEntry();
  const del = useDeleteJournalEntry();
  const [dialog, setDialog] = useState<'post' | 'delete' | 'reverse' | null>(null);

  if (isLoading) return <PageLoader />;
  if (error || !entry) return <ErrorAlert error={error ?? 'Бичилт олдсонгүй'} onRetry={() => void refetch()} />;

  const lines = entry.lines.slice().sort((a, b) => a.lineNo - b.lineNo);
  const totalDebit = sumMoney(lines.map((l) => l.debit));
  const totalCredit = sumMoney(lines.map((l) => l.credit));
  const isTreasury = entry.source === 'treasury';
  const isOpening = entry.source === 'opening';
  // Автоматаар үүссэн (касс/харилцах, эхний үлдэгдэл) бичилтэд журналын гар үйлдэл байхгүй
  const isSystem = isSystemSource(entry.source);
  const canReverse = entry.status === 'posted' && !entry.reversalOfId && !isSystem;
  const hasPartners = lines.some((l) => l.partnerName);

  const doPost = async () => {
    try {
      const posted = await post.mutateAsync(entry.id);
      toast.success(`Бичилт батлагдлаа: ${posted.number ?? ''}`);
      setDialog(null);
    } catch {
      /* dialog дотор */
    }
  };

  const doDelete = async () => {
    try {
      await del.mutateAsync(entry.id);
      toast.success('Ноорог бичилт устгагдлаа');
      navigate('/journal', { replace: true });
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {entry.number ? <span className="font-mono">{entry.number}</span> : 'Ноорог бичилт'}
            <StatusBadge status={entry.status} />
            <SourceBadge source={entry.source} />
          </span>
        }
        subtitle={entry.description}
        back={
          <Link to="/journal" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> Журналын жагсаалт
          </Link>
        }
        actions={
          <>
            {entry.status === 'draft' && !isSystem && (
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
                <LinkButton to={`/journal/${entry.id}/edit`} icon={<Pencil className="size-4" />}>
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
            {canReverse && (
              <Button icon={<RotateCcw className="size-4" />} onClick={() => setDialog('reverse')}>
                Буцаах
              </Button>
            )}
          </>
        }
      />

      {isTreasury && <TreasuryEntryNotice entry={entry} />}
      {entry.source === 'invoicing' && <InvoicingEntryNotice entry={entry} />}
      {isOpening && (
        <InfoAlert className="mb-4">
          {entry.reversalOfId
            ? 'Энэ бол эхний үлдэгдлийг солих/цуцлах үед үүссэн сторно бичилт. Журналаас өөрчлөх боломжгүй.'
            : 'Энэ бичилт эхний үлдэгдлээс үүссэн тул журналаас засах, устгах, буцаах боломжгүй.'}{' '}
          <Link to="/settings/opening-balances" className="font-medium underline hover:no-underline">
            Эхний үлдэгдэл
          </Link>{' '}
          хуудаснаас өөрчилнө үү.
        </InfoAlert>
      )}

      <Card className="p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
          <InfoItem label="Огноо">{formatDate(entry.date)}</InfoItem>
          <InfoItem label="Дугаар">{entry.number && <span className="font-mono">{entry.number}</span>}</InfoItem>
          <InfoItem label="Баримтын дугаар">{entry.reference}</InfoItem>
          <InfoItem label="Дүн">
            <Amount value={totalDebit} className="font-semibold" />
          </InfoItem>
          <InfoItem label="Үүсгэсэн">{formatDateTime(entry.createdAt)}</InfoItem>
          <InfoItem label="Батласан">{formatDateTime(entry.postedAt)}</InfoItem>
        </dl>
        {(entry.reversalOfId || entry.reversedById) && (
          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            {entry.reversalOfId && (
              <div>
                Энэ бол{' '}
                <Link to={`/journal/${entry.reversalOfId}`} className="font-medium text-blue-700 hover:underline">
                  {entry.reference ?? 'эх бичилт'}
                </Link>{' '}
                бичилтийн буцаалт (сторно).
              </div>
            )}
            {entry.reversedById && (
              <div>
                Энэ бичилт буцаагдсан.{' '}
                <Link to={`/journal/${entry.reversedById}`} className="font-medium text-blue-700 hover:underline">
                  Сторно бичилтийг харах
                </Link>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <th className="w-10 px-3 py-2 text-center">№</th>
              <th className="w-24 px-3 py-2">Код</th>
              <th className="px-3 py-2">Дансны нэр</th>
              {hasPartners && <th className="px-3 py-2">Харилцагч</th>}
              <th className="px-3 py-2">Тайлбар</th>
              <th className="w-40 px-3 py-2 text-right">Дебит</th>
              <th className="w-40 px-3 py-2 text-right">Кредит</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <tr key={l.id} className="hover:bg-slate-50">
                <td className="px-3 py-1.5 text-center text-xs text-slate-400">{i + 1}</td>
                <td className="px-3 py-1.5 font-mono text-xs">{l.accountCode}</td>
                <td className="px-3 py-1.5">
                  {l.accountName}
                  {l.currency && (
                    <span className="ml-2 rounded bg-amber-50 px-1.5 text-[11px] font-medium text-amber-800 tabular-nums">
                      {l.currency} {formatMoney(l.amountCurrency ?? '0')}
                    </span>
                  )}
                </td>
                {hasPartners && <td className="px-3 py-1.5">{l.partnerName}</td>}
                <td className="px-3 py-1.5 text-slate-600">{l.description}</td>
                <td className="px-3 py-1.5 text-right">
                  <Amount value={l.debit} blankZero />
                </td>
                <td className="px-3 py-1.5 text-right">
                  <Amount value={l.credit} blankZero />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
              <td colSpan={hasPartners ? 5 : 4} className="px-3 py-2 text-right text-xs text-slate-600">
                Нийт
              </td>
              <td className="px-3 py-2 text-right">
                <Amount value={totalDebit} />
              </td>
              <td className="px-3 py-2 text-right">
                <Amount value={totalCredit} />
              </td>
            </tr>
          </tfoot>
        </table>
      </Card>

      <ConfirmDialog
        open={dialog === 'post'}
        title="Бичилтийг батлах"
        confirmLabel="Батлах"
        tone="success"
        loading={post.isPending}
        error={post.error}
        onConfirm={() => void doPost()}
        onClose={() => setDialog(null)}
      >
        <p>
          <b>{formatMoney(totalDebit)}</b> төгрөгийн бичилтийг батлах уу? Батласны дараа дугаар олгогдож, засах, устгах боломжгүй болно.
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'delete'}
        title="Ноорог бичилт устгах"
        confirmLabel="Устгах"
        tone="danger"
        loading={del.isPending}
        error={del.error}
        onConfirm={() => void doDelete()}
        onClose={() => setDialog(null)}
      >
        <p>«{entry.description}» ноорог бичилтийг устгах уу? Энэ үйлдлийг буцаах боломжгүй.</p>
      </ConfirmDialog>

      {dialog === 'reverse' && <ReverseDialog entry={entry} open onClose={() => setDialog(null)} />}
    </div>
  );
}
