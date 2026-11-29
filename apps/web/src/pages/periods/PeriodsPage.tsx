import { useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import type { FiscalPeriod } from '@sanhuu/shared';
import { useClosePeriod, useCurrentCompany, usePeriods, useReopenPeriod } from '@/api/hooks';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, InfoAlert, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { currentYear, formatDate, monthName, today } from '@/lib/dates';
import { cn } from '@/lib/cn';

type Action = { kind: 'close' | 'reopen'; period: FiscalPeriod } | null;

export function PeriodsPage() {
  const [year, setYear] = useState(currentYear());
  const { data: periods, isLoading, error, refetch, isFetching } = usePeriods(year);
  const { company } = useCurrentCompany();
  const close = useClosePeriod();
  const reopen = useReopenPeriod();
  const toast = useToast();
  const [action, setAction] = useState<Action>(null);

  const canClose = company?.role === 'owner' || company?.role === 'chief_accountant';
  const canReopen = company?.role === 'owner';
  const years = Array.from({ length: 6 }, (_, i) => currentYear() + 1 - i);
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
          <EmptyState title={`${year} онд тайлант үе үүсээгүй байна`}>Компанийн бүртгэл эхэлсэн оноос хойших онуудыг сонгоно уу.</EmptyState>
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

      <ConfirmDialog
        open={!!action}
        title={action?.kind === 'close' ? 'Тайлант үе хаах' : 'Тайлант үе дахин нээх'}
        confirmLabel={action?.kind === 'close' ? 'Хаах' : 'Дахин нээх'}
        tone={action?.kind === 'close' ? 'primary' : 'danger'}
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
      </ConfirmDialog>
    </div>
  );
}
