import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Pencil, Power, Trash } from 'lucide-react';
import { RecurringFrequencyLabel, type RecurringEntryDetail, type RecurringEntryInput } from '@sanhuu/shared';
import { useCurrentCompany, useDeleteRecurringEntry, useRecurringEntry, useSaveRecurringEntry } from '@/api/hooks';
import { isApiError } from '@/api/errors';
import { Amount, StatusBadge } from '@/components/ledger';
import { Badge, Button, Card, ConfirmDialog, ErrorAlert, InfoAlert, LinkButton, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDate } from '@/lib/dates';
import { canWriteLedger } from '@/lib/permissions';
import { dayOfMonthLabel } from '@/lib/recurring';

const toInput = (r: RecurringEntryDetail, patch: Partial<RecurringEntryInput>): RecurringEntryInput => ({
  name: r.name,
  description: r.description,
  reference: r.reference,
  frequency: r.frequency,
  dayOfMonth: r.dayOfMonth,
  startDate: r.startDate,
  endDate: r.endDate,
  autoPost: r.autoPost,
  isActive: r.isActive,
  lines: r.lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit, description: l.description, partnerId: l.partnerId })),
  ...patch,
});

const DELETE_BLOCKED = 'Энэ загвараас бичилт үүссэн тул устгах боломжгүй. Оронд нь идэвхгүй болгоно уу.';

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
    </div>
  );
}

export function RecurringDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const canEdit = canWriteLedger(company?.role);
  const q = useRecurringEntry(id);
  const save = useSaveRecurringEntry();
  const del = useDeleteRecurringEntry();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (q.isLoading) return <PageLoader />;
  if (q.error) return <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />;
  const r = q.data;
  if (!r) return null;

  const toggleActive = async () => {
    try {
      await save.mutateAsync({ id: r.id, input: toInput(r, { isActive: !r.isActive }) });
      toast.success(r.isActive ? 'Загвар идэвхгүй боллоо' : 'Загвар идэвхжлээ');
    } catch {
      /* алдааг save.error-оор харуулна */
    }
  };

  const remove = async () => {
    setDeleteError(null);
    try {
      await del.mutateAsync(r.id);
      toast.success('Давтагдах бичилт устгагдлаа');
      navigate('/journal/recurring', { replace: true });
    } catch (e) {
      if (isApiError(e, 409)) setDeleteError(e.message.includes("идэвхгүй") ? e.message : `${e.message} ${DELETE_BLOCKED}`);
      else setDeleteError(e instanceof Error ? e.message : 'Устгах үед алдаа гарлаа');
    }
  };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={r.name}
        subtitle={
          <span className="inline-flex items-center gap-2">
            <Badge tone={r.isActive ? 'green' : 'gray'}>{r.isActive ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge>
            <Badge tone={r.autoPost ? 'green' : 'amber'}>{r.autoPost ? 'Шууд батлах' : 'Ноорог'}</Badge>
          </span>
        }
        back={
          <Link to="/journal/recurring" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> Давтагдах бичилтийн жагсаалт
          </Link>
        }
        actions={
          canEdit && (
            <>
              <LinkButton to={`/journal/recurring/${r.id}/edit`} write icon={<Pencil className="size-4" />}>
                Засах
              </LinkButton>
              <Button write icon={<Power className="size-4" />} loading={save.isPending} onClick={() => void toggleActive()}>
                {r.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}
              </Button>
              <Button
                variant="danger"
                write
                icon={<Trash className="size-4" />}
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDelete(true);
                }}
              >
                Устгах
              </Button>
            </>
          )
        }
      />

      <ErrorAlert error={save.error} className="mb-3" />

      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-4">
            <Info label="Гүйлгээний утга">{r.description}</Info>
          </div>
          <Info label="Давтамж">{RecurringFrequencyLabel[r.frequency]}</Info>
          <Info label="Өдөр">{dayOfMonthLabel(r.dayOfMonth)}</Info>
          <Info label="Эхлэх огноо">{formatDate(r.startDate)}</Info>
          <Info label="Дуусах огноо">{r.endDate ? formatDate(r.endDate) : '—'}</Info>
          <Info label="Дүн">
            <Amount value={r.amount} />
          </Info>
          <Info label="Дараагийн огноо">{r.nextDate ? formatDate(r.nextDate) : '—'}</Info>
          <Info label="Сүүлд үүссэн">{r.lastGeneratedDate ? formatDate(r.lastGeneratedDate) : '—'}</Info>
          <Info label="Үүссэн бичилтийн тоо">{r.generatedCount}</Info>
          {r.reference && <Info label="Баримтын дугаар">{r.reference}</Info>}
        </dl>
      </Card>

      <Card className="mt-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <th className="w-10 px-3 py-2 text-center">№</th>
              <th className="px-3 py-2">Данс</th>
              <th className="w-36 px-3 py-2 text-right">Дебит</th>
              <th className="w-36 px-3 py-2 text-right">Кредит</th>
              <th className="px-3 py-2">Харилцагч</th>
              <th className="px-3 py-2">Мөрийн тайлбар</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {r.lines.map((l) => (
              <tr key={l.lineNo}>
                <td className="px-3 py-1.5 text-center text-xs text-slate-400">{l.lineNo}</td>
                <td className="px-3 py-1.5">
                  <span className="font-mono text-xs text-slate-500">{l.accountCode}</span> {l.accountName}
                </td>
                <td className="px-3 py-1.5 text-right">
                  <Amount value={l.debit} blankZero />
                </td>
                <td className="px-3 py-1.5 text-right">
                  <Amount value={l.credit} blankZero />
                </td>
                <td className="px-3 py-1.5">{l.partnerName}</td>
                <td className="px-3 py-1.5 text-slate-600">{l.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="mt-4">
        <div className="border-b border-slate-200 p-3 text-sm font-semibold text-slate-900">Үүсгэсэн бичилтүүд</div>
        {r.generated.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">Одоогоор бичилт үүсээгүй байна.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="w-32 px-3 py-2">Огноо</th>
                <th className="w-40 px-3 py-2">Дугаар</th>
                <th className="w-32 px-3 py-2">Төлөв</th>
                <th className="px-3 py-2">Бичилт</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {r.generated.map((g) => (
                <tr key={g.occurrenceDate}>
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(g.occurrenceDate)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{g.number ?? (g.journalEntryId ? <span className="font-sans text-slate-400 italic">ноорог</span> : '—')}</td>
                  <td className="px-3 py-1.5">{g.status ? <StatusBadge status={g.status} /> : <Badge tone="gray">устгагдсан</Badge>}</td>
                  <td className="px-3 py-1.5">
                    {g.journalEntryId ? (
                      <Link to={`/journal/${g.journalEntryId}`} className="text-blue-700 hover:underline">
                        Бичилт харах
                      </Link>
                    ) : (
                      <span className="text-slate-400">устгагдсан</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <ConfirmDialog
        open={confirmDelete}
        title="Давтагдах бичилт устгах"
        confirmLabel="Устгах"
        tone="danger"
        loading={del.isPending}
        onConfirm={() => void remove()}
        onClose={() => setConfirmDelete(false)}
      >
        <p>«{r.name}» загварыг устгах уу?</p>
        {deleteError && <InfoAlert tone="amber">{deleteError}</InfoAlert>}
      </ConfirmDialog>
    </div>
  );
}
