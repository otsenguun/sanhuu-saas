import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarPlus, CircleCheck, CircleExclamationPoint, Lock, LockOpen } from 'lucide-react';
import type { FiscalPeriod } from '@sanhuu/shared';
import { useClosePeriod, useCreateFiscalYear, useCurrentCompany, usePeriodCloseChecklist, usePeriods, useReopenPeriod } from '@/api/hooks';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Field,
  InfoAlert,
  Input,
  Modal,
  PageHeader,
  PageLoader,
  Select,
} from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { currentYear, formatDate, monthName, today } from '@/lib/dates';
import { cn } from '@/lib/cn';

type Action = { kind: 'close' | 'reopen'; period: FiscalPeriod } | null;

/** Iteration 11b: үе хаахаас өмнөх шалгах жагсаалт (анхааруулга нь хаахыг хориглохгүй) */
function CloseChecklist({ periodId }: { periodId: string }) {
  const { data, isLoading, error } = usePeriodCloseChecklist(periodId);
  if (isLoading) return <div className="mt-3 text-sm text-slate-500">Шалгаж байна…</div>;
  if (error || !data) return <ErrorAlert className="mt-3" error={error} />;
  return (
    <div className="mt-3 rounded-md border border-slate-200">
      <div className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
        Хаахын өмнөх шалгалт {data.warnings ? `· ${data.warnings} анхааруулга` : '· бүгд хэвийн'}
      </div>
      <ul className="divide-y divide-slate-100">
        {data.items.map((i) => (
          <li key={i.key} className="flex items-start gap-2 px-3 py-2 text-sm">
            {i.status === 'ok' ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Хэвийн" />
            ) : (
              <CircleExclamationPoint className="mt-0.5 size-4 shrink-0 text-amber-600" aria-label="Анхааруулга" />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-800">{i.label}</div>
              <div className="text-xs text-slate-500">{i.detail}</div>
            </div>
            {i.status === 'warning' && (
              <Link to={i.link} className="shrink-0 text-xs text-blue-700 hover:underline">
                Нээх
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Шинэ тайлант жил: компанийн эхлэх сараас 12 үе үүснэ (аль нэг нь байвал 409) */
function NewFiscalYearDialog({ defaultYear, onClose, onCreated }: { defaultYear: number; onClose: () => void; onCreated: (year: number) => void }) {
  const create = useCreateFiscalYear();
  const toast = useToast();
  const [yearText, setYearText] = useState(String(defaultYear));
  const year = Number(yearText);
  const yearError = !/^\d{4}$/.test(yearText) || year < 2000 || year > 2100 ? '2000–2100 хооронд он оруулна уу' : null;

  const submit = async () => {
    if (yearError) return;
    try {
      const periods = await create.mutateAsync({ year });
      toast.success(`${year} оны ${periods.length} тайлант үе нээгдлээ`);
      onCreated(periods[0]?.year ?? year);
    } catch {
      /* create.error */
    }
  };

  return (
    <Modal
      open
      size="sm"
      title="Шинэ тайлант жил нээх"
      onClose={create.isPending ? () => {} : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Болих
          </Button>
          <Button variant="primary" icon={<CalendarPlus className="size-4" />} loading={create.isPending} disabled={!!yearError} onClick={() => void submit()}>
            Нээх
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-sm text-slate-600">Компанийн тайлант жилийн эхлэх сараас эхлэн 12 сарын тайлант үе нээлттэй төлөвтэй үүснэ.</p>
        <Field label="Он" htmlFor="fy-year" required error={yearError ?? undefined}>
          <Input id="fy-year" inputMode="numeric" maxLength={4} value={yearText} invalid={!!yearError} onChange={(e) => setYearText(e.target.value.trim())} className="w-32" />
        </Field>
        <ErrorAlert error={create.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function PeriodsPage() {
  const [year, setYear] = useState(currentYear());
  const { data: periods, isLoading, error, refetch, isFetching } = usePeriods(year);
  const { company } = useCurrentCompany();
  const close = useClosePeriod();
  const reopen = useReopenPeriod();
  const toast = useToast();
  const [action, setAction] = useState<Action>(null);
  const [newYearOpen, setNewYearOpen] = useState(false);

  const canClose = company?.role === 'owner' || company?.role === 'chief_accountant';
  const canReopen = company?.role === 'owner';
  const years = [...new Set([year, ...Array.from({ length: 6 }, (_, i) => currentYear() + 1 - i)])].sort((a, b) => b - a);
  const defaultNewYear = periods && periods.length === 0 ? year : year + 1;
  const t = today();
  const mutation = action?.kind === 'reopen' ? reopen : close;

  const confirm = async () => {
    if (!action) return;
    try {
      await mutation.mutateAsync(action.period.id);
      toast.success(
        `${action.period.year} оны ${monthName(action.period.month).toLowerCase()} ${action.kind === 'close' ? 'хаагдлаа' : 'дахин нээгдлээ'}`,
      );
      setAction(null);
    } catch {
      /* dialog дотор харуулна */
    }
  };

  const openDialog = (a: NonNullable<Action>) => {
    close.reset();
    reopen.reset();
    setAction(a);
  };

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Тайлант үе"
        subtitle="Хаагдсан үед журналын бичилт батлах, буцаах боломжгүй"
        actions={
          <>
          <Button
            icon={<CalendarPlus className="size-4" />}
            disabled={!canClose}
            title={canClose ? undefined : 'Тайлант жил нээх эрх зөвхөн эзэмшигч, ерөнхий нягтланд байна'}
            onClick={() => setNewYearOpen(true)}
          >
            Шинэ тайлант жил нээх
          </Button>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Он
            <Select value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-28">
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </label>
          </>
        }
      />

      {!canClose && (
        <InfoAlert className="mb-3">Тайлант үе хаах эрх зөвхөн эзэмшигч, ерөнхий нягтланд, дахин нээх эрх эзэмшигчид байна.</InfoAlert>
      )}

      <Card className={cn(isFetching && !isLoading && 'opacity-70')}>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !periods?.length ? (
          <EmptyState title={`${year} онд тайлант үе үүсээгүй байна`}>«Шинэ тайлант жил нээх» товчоор энэ оны тайлант үеийг үүсгэнэ үү.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="px-4 py-2">Сар</th>
                <th className="px-4 py-2">Эхлэх огноо</th>
                <th className="px-4 py-2">Дуусах огноо</th>
                <th className="px-4 py-2">Төлөв</th>
                <th className="px-4 py-2 text-right">Үйлдэл</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {periods.map((p) => {
                const isCurrent = p.startDate <= t && t <= p.endDate;
                return (
                  <tr key={p.id} className={cn('hover:bg-slate-50', isCurrent && 'bg-blue-50/40')}>
                    <td className="px-4 py-2 font-medium text-slate-900">
                      {monthName(p.month)}
                      {isCurrent && <span className="ml-2 text-xs font-normal text-blue-700">(одоогийн)</span>}
                    </td>
                    <td className="px-4 py-2 text-slate-600 tabular-nums">{formatDate(p.startDate)}</td>
                    <td className="px-4 py-2 text-slate-600 tabular-nums">{formatDate(p.endDate)}</td>
                    <td className="px-4 py-2">
                      {p.status === 'open' ? (
                        <Badge tone="green">
                          <LockOpen className="size-3" /> Нээлттэй
                        </Badge>
                      ) : (
                        <Badge tone="gray">
                          <Lock className="size-3" /> Хаагдсан
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {p.status === 'open' ? (
                        <Button
                          size="sm"
                          icon={<Lock className="size-3.5" />}
                          disabled={!canClose}
                          onClick={() => openDialog({ kind: 'close', period: p })}
                        >
                          Хаах
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          icon={<LockOpen className="size-3.5" />}
                          disabled={!canReopen}
                          onClick={() => openDialog({ kind: 'reopen', period: p })}
                        >
                          Дахин нээх
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {newYearOpen && (
        <NewFiscalYearDialog
          defaultYear={defaultNewYear}
          onClose={() => setNewYearOpen(false)}
          onCreated={(y) => {
            setNewYearOpen(false);
            setYear(y);
          }}
        />
      )}

      <ConfirmDialog
        open={!!action}
        title={action?.kind === 'close' ? 'Тайлант үе хаах' : 'Тайлант үе дахин нээх'}
        confirmLabel={action?.kind === 'close' ? 'Хаах' : 'Дахин нээх'}
        tone={action?.kind === 'close' ? 'primary' : 'danger'}
        size={action?.kind === 'close' ? 'md' : 'sm'}
        loading={mutation.isPending}
        error={mutation.error}
        onConfirm={() => void confirm()}
        onClose={() => setAction(null)}
      >
        {action && (
          <p>
            <b>
              {action.period.year} оны {monthName(action.period.month).toLowerCase()}
            </b>{' '}
            ({formatDate(action.period.startDate)} – {formatDate(action.period.endDate)}){' '}
            {action.kind === 'close'
              ? 'тайлант үеийг хаах уу? Хаасны дараа энэ үед бичилт батлах, буцаах боломжгүй болно.'
              : 'тайлант үеийг дахин нээх үү? Нээсний дараа энэ үеийн бичилтүүдэд өөрчлөлт орж болзошгүй.'}
          </p>
        )}
        {action?.kind === 'close' && <CloseChecklist periodId={action.period.id} />}
      </ConfirmDialog>
    </div>
  );
}
