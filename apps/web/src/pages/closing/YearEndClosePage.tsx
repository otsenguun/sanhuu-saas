import { useState } from 'react';
import { Link } from 'react-router';
import { Archive, Undo2 } from 'lucide-react';
import { formatMoney } from '@sanhuu/shared';
import { useCancelYearEndClose, useCurrentCompany, useRunYearEndClose, useYearEndClose } from '@/api/hooks';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, InfoAlert, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { currentYear, formatDate } from '@/lib/dates';
import { canManagePeriods } from '@/lib/permissions';

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'green' | 'red' }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cn('mt-1 text-lg font-semibold tabular-nums', tone === 'green' && 'text-emerald-700', tone === 'red' && 'text-red-600')}>
        {formatMoney(value)}
      </div>
    </Card>
  );
}

export function YearEndClosePage() {
  const { company } = useCurrentCompany();
  const canClose = canManagePeriods(company?.role);
  const toast = useToast();
  const [year, setYear] = useState(currentYear() - 1);
  const { data: p, isLoading, error, refetch } = useYearEndClose(year);
  const run = useRunYearEndClose();
  const cancel = useCancelYearEndClose();
  const [confirm, setConfirm] = useState<'close' | 'cancel' | null>(null);
  const years = Array.from({ length: 6 }, (_, i) => currentYear() - i);
  const closed = !!p?.closingEntryId;
  const profit = p ? Number(p.netProfit) : 0;

  const submit = async () => {
    try {
      if (confirm === 'close') {
        await run.mutateAsync({ fiscalYear: year });
        toast.success(`${year} оны жилийн хаалт хийгдлээ`);
      } else {
        await cancel.mutateAsync(year);
        toast.success(`${year} оны жилийн хаалт цуцлагдлаа`);
      }
      setConfirm(null);
    } catch {
      /* dialog */
    }
  };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Жилийн хаалт"
        subtitle="Орлого, зардлын дансуудыг хааж цэвэр ашгийг хуримтлагдсан ашигт шилжүүлнэ"
        actions={
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Тайлант жил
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

      {isLoading ? (
        <Card>
          <PageLoader />
        </Card>
      ) : error || !p ? (
        <ErrorAlert error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <span>
              {formatDate(p.startDate)} – {formatDate(p.endDate)}
            </span>
            {closed ? (
              <Badge tone="green">
                Хаагдсан:{' '}
                <Link to={`/journal/${p.closingEntryId}`} className="underline">
                  {p.closingEntryNumber}
                </Link>
                {p.carryForwardEntryId && (
                  <>
                    {', '}
                    <Link to={`/journal/${p.carryForwardEntryId}`} className="underline">
                      {p.carryForwardEntryNumber}
                    </Link>
                  </>
                )}
              </Badge>
            ) : (
              <Badge tone="gray">Хаагдаагүй</Badge>
            )}
          </div>

          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Stat label="Орлого" value={p.totalRevenue} />
            <Stat label="Зардал" value={p.totalExpense} />
            <Stat label={profit < 0 ? 'Цэвэр алдагдал' : 'Цэвэр ашиг'} value={p.netProfit} tone={profit < 0 ? 'red' : 'green'} />
          </div>

          {p.blockers.length > 0 && (
            <InfoAlert tone="amber" className="mb-3">
              <div className="font-medium">Хаалт хийхийн өмнө:</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {p.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
              <Link to="/periods" className="mt-1 inline-block underline">
                Тайлант үе рүү очих
              </Link>
            </InfoAlert>
          )}

          {!closed && (
            <InfoAlert className="mb-3">
              <b>{formatDate(p.endDate)}</b>-ний огноогоор орлого, зардлын дансууд тэглэгдэж цэвэр ашиг «Тайлант үеийн ашиг» (5302)
              дансанд, <b>{formatDate(p.carryForwardDate)}</b>-ний огноогоор «Өмнөх үеийн хуримтлагдсан ашиг» (5301) руу шилжинэ.
              Хаалтын бичилт ОДТ-д орохгүй.
            </InfoAlert>
          )}

          <Card>
            {p.lines.length === 0 ? (
              <EmptyState title={closed ? 'Орлого, зардлын дансууд хаагдсан' : 'Орлого, зардлын үлдэгдэл алга'} />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                    <th className="px-4 py-2">Данс</th>
                    <th className="px-4 py-2">Төрөл</th>
                    <th className="px-4 py-2 text-right">Дебит</th>
                    <th className="px-4 py-2 text-right">Кредит</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {p.lines.map((l) => {
                    const v = Number(l.balance);
                    return (
                      <tr key={l.accountId} className="hover:bg-slate-50">
                        <td className="px-4 py-2">
                          <span className="font-mono text-xs text-slate-500">{l.accountCode}</span> {l.accountName}
                        </td>
                        <td className="px-4 py-2 text-slate-600">{l.type === 'revenue' ? 'Орлого' : 'Зардал'}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{v > 0 ? formatMoney(l.balance) : ''}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{v < 0 ? formatMoney(l.balance.replace('-', '')) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          {canClose ? (
            <div className="mt-3 flex gap-2">
              {closed ? (
                <Button icon={<Undo2 className="size-4" />} onClick={() => (cancel.reset(), setConfirm('cancel'))}>
                  Хаалтыг цуцлах
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Archive className="size-4" />}
                  disabled={p.blockers.length > 0 || p.lines.length === 0}
                  onClick={() => (run.reset(), setConfirm('close'))}
                >
                  Жилийн хаалт хийх
                </Button>
              )}
            </div>
          ) : (
            <InfoAlert className="mt-3">Жилийн хаалт хийх эрх зөвхөн эзэмшигч, ерөнхий нягтланд байна.</InfoAlert>
          )}

          <ConfirmDialog
            open={!!confirm}
            title={confirm === 'cancel' ? 'Жилийн хаалт цуцлах' : 'Жилийн хаалт хийх'}
            confirmLabel={confirm === 'cancel' ? 'Цуцлах' : 'Хаах'}
            tone={confirm === 'cancel' ? 'danger' : 'primary'}
            loading={run.isPending || cancel.isPending}
            error={run.error ?? cancel.error}
            onClose={() => setConfirm(null)}
            onConfirm={() => void submit()}
          >
            {confirm === 'cancel'
              ? `${year} оны хаалтын бичилтүүдийг сторнодоно. Холбогдох үеүд нээлттэй байх ёстой.`
              : `${year} оны ${profit < 0 ? 'цэвэр алдагдал' : 'цэвэр ашиг'} ${formatMoney(p?.netProfit ?? '0')}₮-ийг хуримтлагдсан ашигт шилжүүлэх үү?`}
          </ConfirmDialog>
        </>
      )}
    </div>
  );
}
