import { useMemo, useState } from 'react';
import Decimal from 'decimal.js';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Ban, HandCoins, Plus, Send } from 'lucide-react';
import { PayrollAdvanceStatusLabel, type PayrollAdvance, type PayrollAdvanceStatus } from '@sanhuu/shared';
import { useCancelPayrollAdvance, useCashBankAccounts, useCreatePayrollAdvance, useCurrentCompany, useEmployees, usePayrollAdvance, usePayrollAdvances, usePayrollSettings } from '@/api/hooks';
import { EntryLink, FaHead, InfoItem } from '@/components/fixed-assets';
import { Amount } from '@/components/ledger';
import { MoneyInput } from '@/components/MoneyInput';
import { useToast } from '@/components/toast-context';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Field, InfoAlert, Input, LinkButton, PageHeader, PageLoader, Select } from '@/components/ui';
import { currentYear, formatDate, MONTH_NAMES, today } from '@/lib/dates';
import { canWriteInvoicing } from '@/lib/permissions';
import { advanceTotal, fillAmountsByPercent, isEmployeeEligible, parseAdvanceDraft, payrollPeriodLabel } from '@/lib/payroll';

const StatusBadge = ({ status }: { status: PayrollAdvanceStatus }) => <Badge tone={status === 'posted' ? 'green' : 'red'}>{PayrollAdvanceStatusLabel[status]}</Badge>;

const YEARS = (): number[] => {
  const y = currentYear();
  return [y - 2, y - 1, y, y + 1];
};

/* ---------------- Жагсаалт ---------------- */

export function PayrollAdvancesPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const [params, setParams] = useSearchParams();
  const now = new Date();
  const year = Number(params.get('year')) || now.getFullYear();
  const month = Number(params.get('month')) || now.getMonth() + 1;
  const setPeriod = (y: number, m: number) => setParams({ year: String(y), month: String(m) }, { replace: true });
  const q = usePayrollAdvances({ year, month });
  const rows = q.data ?? [];
  const total = rows.filter((r) => r.status === 'posted').reduce((s, r) => s.plus(r.total), new Decimal(0)).toFixed(2);

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Цалингийн урьдчилгаа"
        subtitle="Сарын цалингаас суутгах урьдчилгаа олголт"
        actions={
          canEdit && (
            <LinkButton variant="primary" write to={`/payroll/advances/new?year=${year}&month=${month}`} icon={<Plus className="size-4" />}>
              Урьдчилгаа олгох
            </LinkButton>
          )
        }
      />
      <div className="mb-3 flex gap-2">
        <Select aria-label="Жил" className="w-28" value={year} onChange={(e) => setPeriod(Number(e.target.value), month)}>
          {[...new Set([...YEARS(), year])].sort().map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </Select>
        <Select aria-label="Сар" className="w-36" value={month} onChange={(e) => setPeriod(year, Number(e.target.value))}>
          {MONTH_NAMES.map((n, i) => (
            <option key={n} value={i + 1}>
              {n}
            </option>
          ))}
        </Select>
      </div>
      <Card>
        {q.isLoading ? (
          <PageLoader />
        ) : q.error ? (
          <ErrorAlert className="m-3" error={q.error} onRetry={() => void q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Урьдчилгаа олгоогүй байна" icon={<HandCoins className="size-8" />}>
            {payrollPeriodLabel(year, month)} сарын урьдчилгаа бүртгэгдээгүй.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <FaHead>
                <th className="w-28 px-3 py-2">Огноо</th>
                <th className="w-24 px-3 py-2">Сар</th>
                <th className="px-3 py-2">Касс / харилцах</th>
                <th className="w-24 px-3 py-2 text-right">Ажилтан</th>
                <th className="px-3 py-2 text-right">Нийт дүн</th>
                <th className="w-28 px-3 py-2">Төлөв</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-blue-50/50">
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      <Link className="font-medium text-blue-700 hover:underline" to={`/payroll/advances/${r.id}`}>
                        {formatDate(r.date)}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{payrollPeriodLabel(r.year, r.month)}</td>
                    <td className="px-3 py-1.5">{r.cashBankAccount.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.employeeCount}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.total} />
                    </td>
                    <td className="px-3 py-1.5">
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 font-semibold">
                  <td className="px-3 py-2" colSpan={4}>
                    Нийт (олгосон)
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={total} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------- Олголтын маягт ---------------- */

export function PayrollAdvanceFormPage() {
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const now = new Date();
  const [year, setYear] = useState(Number(params.get('year')) || now.getFullYear());
  const [month, setMonth] = useState(Number(params.get('month')) || now.getMonth() + 1);
  const [date, setDate] = useState(today());
  const [accountId, setAccountId] = useState('');
  const [description, setDescription] = useState('');
  const [pct, setPct] = useState('40');
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [localError, setLocalError] = useState<string | null>(null);

  const create = useCreatePayrollAdvance();
  const settingsQ = usePayrollSettings();
  const accountsQ = useCashBankAccounts();
  const empQ = useEmployees({ isActive: 'true', page: 1, pageSize: 200 });
  const eligible = useMemo(() => (empQ.data?.items ?? []).filter((e) => isEmployeeEligible(e, year, month)), [empQ.data, year, month]);
  const accounts = (accountsQ.data ?? []).filter((a) => a.isActive);
  const total = advanceTotal(selected, amounts);
  const count = eligible.filter((e) => selected[e.id]).length;
  const noAdvanceAccount = settingsQ.data !== undefined && !settingsQ.data.advanceAccount;

  const submit = async () => {
    setLocalError(null);
    create.reset();
    const r = parseAdvanceDraft({
      date,
      year,
      month,
      cashBankAccountId: accountId,
      description,
      selected: Object.fromEntries(eligible.map((e) => [e.id, !!selected[e.id]])),
      amounts,
    });
    if (!r.ok) {
      setLocalError(!accountId ? 'Касс / харилцах данс сонгоно уу' : r.message);
      return;
    }
    try {
      const adv = await create.mutateAsync(r.data);
      toast.success('Урьдчилгаа олгогдлоо');
      navigate(`/payroll/advances/${adv.id}`);
    } catch {
      /* create.error */
    }
  };

  if (empQ.isLoading || accountsQ.isLoading || settingsQ.isLoading) return <PageLoader />;
  const err = empQ.error ?? accountsQ.error ?? settingsQ.error;

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Урьдчилгаа олгох"
        actions={
          <LinkButton to={`/payroll/advances?year=${year}&month=${month}`} icon={<ArrowLeft className="size-4" />}>
            Жагсаалт
          </LinkButton>
        }
      />
      {!canEdit && (
        <InfoAlert tone="amber" className="mb-3">
          Урьдчилгаа олгох эрх танд байхгүй.
        </InfoAlert>
      )}
      {noAdvanceAccount && (
        <InfoAlert tone="amber" className="mb-3">
          Цалингийн тохиргоонд «Урьдчилгааны данс» сонгогдоогүй байна. <Link className="underline" to="/settings/payroll">Тохиргоо</Link>
        </InfoAlert>
      )}
      <ErrorAlert className="mb-3" error={err} />
      <Card className="mb-4 p-4">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Олгосон огноо" htmlFor="adv-date" required>
            <Input id="adv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Жил" htmlFor="adv-year" required>
            <Select id="adv-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {[...new Set([...YEARS(), year])].sort().map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Сар" htmlFor="adv-month" required hint="Аль сарын цалингаас суутгах">
            <Select id="adv-month" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTH_NAMES.map((n, i) => (
                <option key={n} value={i + 1}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Касс / харилцах" htmlFor="adv-account" required>
            <Select id="adv-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Сонгоно уу</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Тайлбар" htmlFor="adv-desc" className="md:col-span-4">
            <Input id="adv-desc" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={`${year} оны ${month}-р сарын цалингийн урьдчилгаа`} />
          </Field>
        </div>
      </Card>
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <Field label="Үндсэн цалингийн хувь (%)" htmlFor="adv-pct">
            <Input id="adv-pct" inputMode="decimal" className="w-24 text-right" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d.]/g, ''))} />
          </Field>
          <Button onClick={() => setAmounts((a) => fillAmountsByPercent(eligible, selected, a, pct))} disabled={count === 0}>
            Үндсэн цалингийн {pct || 0} %-иар бөглөх
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              const all = eligible.every((e) => selected[e.id]);
              setSelected(Object.fromEntries(eligible.map((e) => [e.id, !all])));
            }}
          >
            Бүгдийг сонгох / болиулах
          </Button>
        </div>
        {eligible.length === 0 ? (
          <EmptyState title="Ажилтан байхгүй">{payrollPeriodLabel(year, month)} сард ажиллах ажилтан олдсонгүй.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <FaHead>
              <th className="w-10 px-3 py-2" />
              <th className="px-3 py-2">Ажилтан</th>
              <th className="px-3 py-2 text-right">Үндсэн цалин</th>
              <th className="w-48 px-3 py-2 text-right">Урьдчилгаа</th>
            </FaHead>
            <tbody className="divide-y divide-slate-100">
              {eligible.map((e) => (
                <tr key={e.id}>
                  <td className="px-3 py-1.5">
                    <input type="checkbox" aria-label={`Сонгох ${e.code}`} checked={!!selected[e.id]} onChange={(ev) => setSelected((s) => ({ ...s, [e.id]: ev.target.checked }))} />
                  </td>
                  <td className="px-3 py-1.5">
                    <span className="font-mono text-xs text-slate-500">{e.code}</span> {e.lastName} {e.firstName}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={e.baseSalary} />
                  </td>
                  <td className="px-3 py-1">
                    <MoneyInput
                      aria-label={`Урьдчилгаа ${e.code}`}
                      className="h-8 w-40 rounded border border-slate-300 px-2 text-right tabular-nums"
                      value={amounts[e.id] ?? ''}
                      disabled={!selected[e.id]}
                      onValueChange={(v) => setAmounts((a) => ({ ...a, [e.id]: v }))}
                      placeholder="0"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 font-semibold">
                <td className="px-3 py-2" colSpan={3}>
                  Нийт ({count} ажилтан)
                </td>
                <td className="px-3 py-2 text-right" data-testid="advance-total">
                  <Amount value={total.toFixed(2)} />
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </Card>
      <ErrorAlert className="mb-3" error={localError ?? create.error} />
      {canEdit && (
        <div className="flex justify-end">
          <Button variant="primary" write icon={<Send className="size-4" />} loading={create.isPending} disabled={count === 0} onClick={() => void submit()}>
            Олгох
          </Button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Дэлгэрэнгүй ---------------- */

function CancelDialog({ adv, onClose }: { adv: PayrollAdvance; onClose: () => void }) {
  const cancel = useCancelPayrollAdvance();
  const toast = useToast();
  const [date, setDate] = useState('');
  return (
    <ConfirmDialog
      open
      title="Урьдчилгааг цуцлах уу?"
      tone="danger"
      confirmLabel="Цуцлах"
      loading={cancel.isPending}
      error={cancel.error}
      onClose={onClose}
      onConfirm={() => {
        void cancel
          .mutateAsync({ id: adv.id, input: date ? { date } : {} })
          .then(() => {
            toast.success('Урьдчилгаа цуцлагдлаа');
            onClose();
          })
          .catch(() => undefined);
      }}
    >
      <p className="mb-3 text-sm text-slate-600">Журналын бичилтийг сторно хийнэ; ноорог цалингийн тооцооны суутгал дахин бодогдоно.</p>
      <Field label="Цуцлах огноо" htmlFor="adv-cancel-date" hint="Хоосон бол олголтын огноо">
        <Input id="adv-cancel-date" type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
    </ConfirmDialog>
  );
}

export function PayrollAdvanceDetailPage() {
  const { id } = useParams();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const q = usePayrollAdvance(id);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (q.isLoading) return <PageLoader />;
  if (q.error || !q.data) return <ErrorAlert error={q.error ?? 'Урьдчилгаа олдсонгүй'} onRetry={() => void q.refetch()} />;
  const a = q.data;
  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`Урьдчилгаа ${formatDate(a.date)}`}
        subtitle={<StatusBadge status={a.status} />}
        actions={
          <>
            <LinkButton to={`/payroll/advances?year=${a.year}&month=${a.month}`} icon={<ArrowLeft className="size-4" />}>
              Жагсаалт
            </LinkButton>
            {canEdit && a.status === 'posted' && (
              <Button write variant="danger" icon={<Ban className="size-4" />} onClick={() => setCancelOpen(true)}>
                Цуцлах
              </Button>
            )}
          </>
        }
      />
      <Card className="mb-4 p-4">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <InfoItem label="Олгосон огноо">{formatDate(a.date)}</InfoItem>
          <InfoItem label="Суутгах сар">{payrollPeriodLabel(a.year, a.month)}</InfoItem>
          <InfoItem label="Касс / харилцах">{a.cashBankAccount.name}</InfoItem>
          <InfoItem label="Нийт дүн">
            <Amount value={a.total} />₮
          </InfoItem>
          <InfoItem label="Тайлбар">{a.description}</InfoItem>
          <InfoItem label="Журнал">{a.journalEntryId ? <EntryLink id={a.journalEntryId}>Бичилт</EntryLink> : null}</InfoItem>
          {a.reversalEntryId && <InfoItem label="Сторно журнал"><EntryLink id={a.reversalEntryId}>Бичилт</EntryLink></InfoItem>}
        </dl>
      </Card>
      <Card>
        <table className="w-full text-sm">
          <FaHead>
            <th className="w-28 px-3 py-2">Код</th>
            <th className="px-3 py-2">Ажилтан</th>
            <th className="px-3 py-2 text-right">Дүн</th>
          </FaHead>
          <tbody className="divide-y divide-slate-100">
            {a.lines.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-1.5 font-mono text-xs">{l.employeeCode}</td>
                <td className="px-3 py-1.5">{l.employeeName}</td>
                <td className="px-3 py-1.5 text-right">
                  <Amount value={l.amount} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-300 font-semibold">
              <td className="px-3 py-2" colSpan={2}>
                Нийт ({a.employeeCount})
              </td>
              <td className="px-3 py-2 text-right">
                <Amount value={a.total} />
              </td>
            </tr>
          </tfoot>
        </table>
      </Card>
      {cancelOpen && <CancelDialog adv={a} onClose={() => setCancelOpen(false)} />}
    </div>
  );
}
