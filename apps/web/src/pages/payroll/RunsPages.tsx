import { ExportButtons } from '@/components/ExportButtons';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, Calculator, ChevronDown, ChevronRight, FileText, Plus, RefreshCw, Save, Send, Trash2 } from 'lucide-react';
import type { PayrollLine, PayrollRun } from '@sanhuu/shared';
import {
  useCancelPayrollRun,
  useCreatePayrollRun,
  useCurrentCompany,
  useDeletePayrollRun,
  usePayrollRun,
  usePayrollRuns,
  usePostPayrollRun,
  useRefreshPayrollRun,
  useUpdatePayrollLine,
} from '@/api/hooks';
import { EntryLink, FaHead, InfoItem } from '@/components/fixed-assets';
import { Amount } from '@/components/ledger';
import { MoneyInput } from '@/components/MoneyInput';
import { NdshBreakdownTable, ParametersSummary, PayrollStatusBadge, UnverifiedBanner } from '@/components/payroll';
import { useToast } from '@/components/toast-context';
import { Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Field, InfoAlert, Input, LinkButton, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { currentYear, formatDateTime, MONTH_NAMES } from '@/lib/dates';
import { canWriteInvoicing } from '@/lib/permissions';
import { isLineDirty, lineToDraft, parseLineDraft, payrollPeriodLabel, type LineDraft } from '@/lib/payroll';
import { errorMessage } from '@/api/errors';

/* ---------------- Жагсаалт ---------------- */

function NewRunDialog({ onClose }: { onClose: () => void }) {
  const create = useCreatePayrollRun();
  const toast = useToast();
  const navigate = useNavigate();
  const now = new Date();
  const [year, setYear] = useState(String(currentYear()));
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [days, setDays] = useState('');
  const yearNum = Number(year);
  const daysNum = days === '' ? undefined : Number(days);
  const validYear = Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2100;
  const validDays = daysNum === undefined || (Number.isInteger(daysNum) && daysNum >= 1 && daysNum <= 31);

  const submit = async () => {
    if (!validYear || !validDays) return;
    try {
      const run = await create.mutateAsync({ year: yearNum, month, scheduledDays: daysNum });
      toast.success(`${payrollPeriodLabel(run.year, run.month)} сарын цалингийн тооцоо үүслээ`);
      navigate(`/payroll/runs/${run.id}`);
    } catch {
      /* create.error */
    }
  };

  return (
    <Modal
      open
      onClose={create.isPending ? () => {} : onClose}
      title="Шинэ цалингийн тооцоо"
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Болих
          </Button>
          <Button variant="primary" write loading={create.isPending} disabled={!validYear || !validDays} onClick={() => void submit()}>
            Үүсгэх
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Жил" htmlFor="run-year" required>
          <Input id="run-year" inputMode="numeric" value={year} invalid={!validYear} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </Field>
        <Field label="Сар" htmlFor="run-month" required>
          <Select id="run-month" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTH_NAMES.map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ажлын өдөр" htmlFor="run-days" hint="Хоосон бол Да-Ба өдрийн тоо" error={validDays ? undefined : '1–31'}>
          <Input id="run-days" inputMode="numeric" value={days} invalid={!validDays} onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 2))} />
        </Field>
      </div>
      <ErrorAlert className="mt-3" error={create.error} />
    </Modal>
  );
}

export function PayrollRunsPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data, isLoading, error, refetch } = usePayrollRuns();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Цалингийн тооцоо"
        subtitle="Сар бүрийн цалин, НДШ, ХХОАТ-ын тооцоо"
        actions={
          canEdit && (
            <Button variant="primary" write icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
              Шинэ тооцоо
            </Button>
          )
        }
      />
      <Card>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data || data.length === 0 ? (
          <EmptyState title="Цалингийн тооцоо байхгүй" icon={<Calculator className="size-8" />}>
            Эхний сарын тооцоогоо үүсгэнэ үү.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <FaHead>
                <th className="w-28 px-3 py-2">Үе</th>
                <th className="w-32 px-3 py-2">Төлөв</th>
                <th className="w-24 px-3 py-2 text-right">Ажилтан</th>
                <th className="px-3 py-2 text-right">Нийт олговор</th>
                <th className="px-3 py-2 text-right">Гарт олгох</th>
                <th className="w-32 px-3 py-2">Журнал</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {data.map((r) => (
                  <tr key={r.id} onClick={() => navigate(`/payroll/runs/${r.id}`)} className="cursor-pointer hover:bg-blue-50/50">
                    <td className="px-3 py-1.5 font-medium whitespace-nowrap">{payrollPeriodLabel(r.year, r.month)}</td>
                    <td className="px-3 py-1.5">
                      <PayrollStatusBadge status={r.status} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.employeeCount}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.totals.gross} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.totals.net} />
                    </td>
                    <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
                      {r.journalEntryId ? <EntryLink id={r.journalEntryId}>Бичилт</EntryLink> : <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <NewRunDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

/* ---------------- Дэлгэрэнгүй ---------------- */

const cell = 'px-2 py-1.5 text-right';
const num = 'h-7 w-24 rounded border border-slate-300 px-1.5 text-right text-xs tabular-nums';

function LineRow({ run, line, editable }: { run: PayrollRun; line: PayrollLine; editable: boolean }) {
  const update = useUpdatePayrollLine();
  const toast = useToast();
  const [d, setD] = useState<LineDraft>(() => lineToDraft(line));
  const [localError, setLocalError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const dirty = editable && isLineDirty(d, line);
  const set = (patch: Partial<LineDraft>) => {
    setD((x) => ({ ...x, ...patch }));
    setLocalError(null);
    update.reset();
  };

  const save = async () => {
    const r = parseLineDraft(d, line.note);
    if (!r.ok) {
      setLocalError(r.message);
      return;
    }
    try {
      await update.mutateAsync({ runId: run.id, lineId: line.id, input: r.data });
      toast.success(`${line.employeeName}: хадгалагдлаа`);
    } catch {
      /* update.error */
    }
  };

  const money = (k: 'overtime' | 'bonus' | 'otherAdditions' | 'advance' | 'otherDeductions', label: string) =>
    editable ? (
      <td className="px-1 py-1">
        <MoneyInput aria-label={label} className={num} value={d[k]} onValueChange={(v) => set({ [k]: v })} placeholder="0" />
      </td>
    ) : (
      <td className={cell}>
        <Amount value={line[k]} blankZero />
      </td>
    );

  const err = localError ?? (update.error ? errorMessage(update.error) : null);

  return (
    <>
      <tr className={dirty ? 'bg-amber-50/60' : undefined}>
        <td className="px-2 py-1.5 whitespace-nowrap">
          <button type="button" aria-expanded={open} aria-label="НДШ-ийн задаргаа" title="НДШ-ийн задаргаа" className="mr-1 align-middle text-slate-400 hover:text-slate-700" onClick={() => setOpen((v) => !v)}>
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
          <span className="font-mono text-xs text-slate-500">{line.employeeCode}</span> {line.employeeName}
        </td>
        <td className="px-2 py-1.5 font-mono text-xs">{line.insuredTypeCode}</td>
        {editable ? (
          <td className="px-1 py-1">
            <Input aria-label="Ажилласан өдөр" inputMode="decimal" className="h-7 w-16 px-1.5 text-right text-xs" value={d.workedDays} onChange={(e) => set({ workedDays: e.target.value.replace(/[^\d.]/g, '') })} />
          </td>
        ) : (
          <td className={cell}>{line.workedDays}</td>
        )}
        <td className={cell}><Amount value={line.baseSalary} /></td>
        <td className={cell}><Amount value={line.earned} /></td>
        {money('overtime', 'Илүү цаг')}
        {money('bonus', 'Бонус')}
        {money('otherAdditions', 'Бусад нэмэгдэл')}
        <td className={`${cell} font-medium`}><Amount value={line.gross} /></td>
        <td className={cell}><Amount value={line.employeeNdsh} /></td>
        <td className={cell}><Amount value={line.pitBeforeCredit} /></td>
        <td className={cell}><Amount value={line.pitCredit} blankZero /></td>
        <td className={cell}><Amount value={line.pit} /></td>
        {money('advance', 'Урьдчилгаа')}
        {money('otherDeductions', 'Бусад суутгал')}
        <td className={`${cell} font-semibold`}><Amount value={line.net} /></td>
        <td className={cell}><Amount value={line.employerNdsh} /></td>
        <td className="px-2 py-1 whitespace-nowrap">
          {dirty && (
            <Button size="sm" variant="primary" write icon={<Save className="size-3.5" />} loading={update.isPending} onClick={() => void save()}>
              Хадгалах
            </Button>
          )}
          {!dirty && (
            <LinkButton size="sm" variant="ghost" to={`/payroll/runs/${run.id}/payslips/${line.employeeId}`} icon={<FileText className="size-3.5" />}>
              Хуудас
            </LinkButton>
          )}
        </td>
      </tr>
      {open && (
        <tr className="bg-slate-50/70">
          <td colSpan={18} className="px-6 py-2">
            <NdshBreakdownTable breakdown={line.ndshBreakdown} accidentRate={line.accidentRate} employeeTotal={line.employeeNdsh} employerTotal={line.employerNdsh} />
          </td>
        </tr>
      )}
      {err && (
        <tr>
          <td colSpan={18} className="px-2 pb-1 text-xs text-red-600" role="alert">
            {line.employeeName}: {err}
          </td>
        </tr>
      )}
    </>
  );
}

export function PayrollRunDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: run, isLoading, error, refetch } = usePayrollRun(id);
  const refresh = useRefreshPayrollRun();
  const del = useDeletePayrollRun();
  const post = usePostPayrollRun();
  const cancel = useCancelPayrollRun();
  const [confirm, setConfirm] = useState<'post' | 'cancel' | 'delete' | null>(null);

  if (isLoading) return <PageLoader />;
  if (error || !run) return <ErrorAlert error={error ?? 'Тооцоо олдсонгүй'} onRetry={() => void refetch()} />;

  const draft = run.status === 'draft';
  const period = payrollPeriodLabel(run.year, run.month);
  const act = confirm === 'post' ? post : confirm === 'cancel' ? cancel : del;

  const doConfirm = async () => {
    try {
      if (confirm === 'post') {
        await post.mutateAsync(run.id);
        toast.success('Цалингийн тооцоо батлагдлаа');
      } else if (confirm === 'cancel') {
        await cancel.mutateAsync(run.id);
        toast.success('Цалингийн тооцоо цуцлагдлаа');
      } else if (confirm === 'delete') {
        await del.mutateAsync(run.id);
        toast.success('Ноорог устгагдлаа');
        navigate('/payroll/runs');
        return;
      }
      setConfirm(null);
    } catch {
      /* dialog дотор */
    }
  };

  const doRefresh = async () => {
    try {
      await refresh.mutateAsync(run.id);
      toast.success('Ажилтан, үндсэн цалин, үзүүлэлт шинэчлэгдлээ');
    } catch {
      /* refresh.error */
    }
  };

  const t = run.totals;
  return (
    <div>
      <PageHeader
        title={`Цалингийн тооцоо ${period}`}
        subtitle={
          <span className="inline-flex items-center gap-2">
            <PayrollStatusBadge status={run.status} />
            Ажлын өдөр: {run.scheduledDays} · Ажилтан: {run.employeeCount}
          </span>
        }
        actions={
          <>
            <LinkButton to="/payroll/runs" icon={<ArrowLeft className="size-4" />}>
              Жагсаалт
            </LinkButton>
            <ExportButtons
              getTable={() => ({
                title: 'Цалингийн тооцоо',
                period,
                fileSuffix: [String(run.year), String(run.month).padStart(2, '0')],
                columns: [
                  { header: 'Код', key: 'code', width: 12 },
                  { header: 'Ажилтан', key: 'name', width: 30 },
                  { header: 'Төрлийн код', key: 'ins', width: 12 },
                  { header: 'Ажилласан өдөр', key: 'days', type: 'quantity' as const },
                  { header: 'Үндсэн цалин', key: 'base', type: 'money' as const },
                  { header: 'Бодогдсон', key: 'earned', type: 'money' as const },
                  { header: 'Илүү цаг', key: 'overtime', type: 'money' as const },
                  { header: 'Бонус', key: 'bonus', type: 'money' as const },
                  { header: 'Бусад нэмэгдэл', key: 'oadd', type: 'money' as const },
                  { header: 'Нийт олговор', key: 'gross', type: 'money' as const },
                  { header: 'НДШ (ажилтан)', key: 'ens', type: 'money' as const },
                  { header: 'ХХОАТ (өмнө)', key: 'pitb', type: 'money' as const },
                  { header: 'Хөнгөлөлт', key: 'cred', type: 'money' as const },
                  { header: 'ХХОАТ', key: 'pit', type: 'money' as const },
                  { header: 'Урьдчилгаа', key: 'adv', type: 'money' as const },
                  { header: 'Бусад суутгал', key: 'oded', type: 'money' as const },
                  { header: 'Гарт олгох', key: 'net', type: 'money' as const },
                  { header: 'НДШ (ажил олгогч)', key: 'rns', type: 'money' as const },
                ],
                rows: run.lines.map((l) => ({
                  values: {
                    code: l.employeeCode, name: l.employeeName, ins: l.insuredTypeCode, days: l.workedDays, base: l.baseSalary, earned: l.earned,
                    overtime: l.overtime, bonus: l.bonus, oadd: l.otherAdditions, gross: l.gross, ens: l.employeeNdsh, pitb: l.pitBeforeCredit,
                    cred: l.pitCredit, pit: l.pit, adv: l.advance, oded: l.otherDeductions, net: l.net, rns: l.employerNdsh,
                  },
                })),
                totals: [{ code: 'Нийт', gross: t.gross, ens: t.employeeNdsh, pit: t.pit, adv: t.advance, oded: t.otherDeductions, net: t.net, rns: t.employerNdsh }],
              })}
            />
            {canEdit && draft && (
              <>
                <Button icon={<RefreshCw className="size-4" />} loading={refresh.isPending} onClick={() => void doRefresh()}>
                  Шинэчлэх
                </Button>
                <Button write variant="danger" icon={<Trash2 className="size-4" />} onClick={() => { del.reset(); setConfirm('delete'); }}>
                  Устгах
                </Button>
                <Button write variant="success" icon={<Send className="size-4" />} onClick={() => { post.reset(); setConfirm('post'); }}>
                  Батлах
                </Button>
              </>
            )}
            {canEdit && run.status === 'posted' && (
              <Button write variant="danger" icon={<Ban className="size-4" />} onClick={() => { cancel.reset(); setConfirm('cancel'); }}>
                Цуцлах
              </Button>
            )}
          </>
        }
      />
      <UnverifiedBanner parameters={run.parameters} className="mb-3" />
      <ErrorAlert className="mb-3" error={refresh.error} />
      {draft && canEdit && <InfoAlert className="mb-3">Ажилласан өдөр, илүү цаг, бонус, нэмэгдэл, урьдчилгаа, суутгалыг мөр бүрт засаад «Хадгалах» дарна — тооцоо дахин бодогдоно.</InfoAlert>}

      <Card className="mb-4">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <FaHead>
              <th className="px-2 py-2">Ажилтан</th>
              <th className="px-2 py-2">Төрлийн код</th>
              <th className="px-2 py-2 text-right">Ажилласан өдөр</th>
              <th className="px-2 py-2 text-right">Үндсэн цалин</th>
              <th className="px-2 py-2 text-right">Бодогдсон</th>
              <th className="px-2 py-2 text-right">Илүү цаг</th>
              <th className="px-2 py-2 text-right">Бонус</th>
              <th className="px-2 py-2 text-right">Бусад нэмэгдэл</th>
              <th className="px-2 py-2 text-right">Нийт олговор</th>
              <th className="px-2 py-2 text-right">НДШ (ажилтан)</th>
              <th className="px-2 py-2 text-right">ХХОАТ (өмнө)</th>
              <th className="px-2 py-2 text-right">Хөнгөлөлт</th>
              <th className="px-2 py-2 text-right">ХХОАТ</th>
              <th className="px-2 py-2 text-right">Урьдчилгаа</th>
              <th className="px-2 py-2 text-right">Бусад суутгал</th>
              <th className="px-2 py-2 text-right">Гарт олгох</th>
              <th className="px-2 py-2 text-right">НДШ (ажил олгогч)</th>
              <th className="w-24 px-2 py-2" />
            </FaHead>
            <tbody className="divide-y divide-slate-100">
              {run.lines.map((l) => (
                <LineRow key={`${l.id}:${JSON.stringify(l)}`} run={run} line={l} editable={canEdit && draft} />
              ))}
              {run.lines.length === 0 && (
                <tr>
                  <td colSpan={18} className="px-3 py-8 text-center text-slate-500">
                    Энэ сард тооцоолох ажилтан алга. Ажилтан нэмээд «Шинэчлэх» дарна уу.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                <td className="px-2 py-2" colSpan={8}>Нийт</td>
                <td className={cell}><Amount value={t.gross} /></td>
                <td className={cell}><Amount value={t.employeeNdsh} /></td>
                <td colSpan={2} />
                <td className={cell}><Amount value={t.pit} /></td>
                <td className={cell}><Amount value={t.advance} /></td>
                <td className={cell}><Amount value={t.otherDeductions} /></td>
                <td className={cell}><Amount value={t.net} /></td>
                <td className={cell}><Amount value={t.employerNdsh} /></td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Журнал</h2>
          <dl className="grid grid-cols-2 gap-3">
            <InfoItem label="Бичилт">{run.journalEntryId ? <EntryLink id={run.journalEntryId}>Харах</EntryLink> : null}</InfoItem>
            <InfoItem label="Сторно">{run.reversalEntryId ? <EntryLink id={run.reversalEntryId}>Харах</EntryLink> : null}</InfoItem>
            <InfoItem label="Батлагдсан">{run.postedAt ? formatDateTime(run.postedAt) : null}</InfoItem>
          </dl>
        </Card>
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Тооцоонд хэрэглэсэн үзүүлэлт</h2>
          <ParametersSummary parameters={run.parameters} insuredTypes={run.insuredTypes.filter((t) => run.lines.some((l) => l.insuredTypeCode === t.code))} />
        </Card>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => void doConfirm()}
        loading={act.isPending}
        error={act.error}
        tone={confirm === 'post' ? 'success' : 'danger'}
        title={confirm === 'post' ? 'Цалин батлах' : confirm === 'cancel' ? 'Цалин цуцлах' : 'Ноорог устгах'}
        confirmLabel={confirm === 'post' ? 'Батлах' : confirm === 'cancel' ? 'Цуцлах' : 'Устгах'}
      >
        {confirm === 'post' && (
          <p className="text-sm text-slate-700">
            {period} сарын цалинг батлан журналд бичнэ (нийт олговор {t.gross} ₮, гарт олгох {t.net} ₮). Батласны дараа мөрийг засах боломжгүй.
          </p>
        )}
        {confirm === 'cancel' && <p className="text-sm text-slate-700">{period} сарын цалингийн журналыг сторно хийж тооцоог цуцална.</p>}
        {confirm === 'delete' && <p className="text-sm text-slate-700">{period} сарын ноорог тооцоог бүр мөсөн устгах уу?</p>}
      </ConfirmDialog>
    </div>
  );
}
