import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { CalendarDays, ClipboardList, FileText, ListTree, Plus, Scale, Wallet } from 'lucide-react';
import { useAccounts, useCurrentCompany, useJournalEntries, usePeriods, useTrialBalance } from '@/api/hooks';
import { Amount, StatusBadge } from '@/components/ledger';
import { Card, EmptyState, ErrorAlert, LinkButton, PageHeader, Spinner } from '@/components/ui';
import { currentYear, formatDate, monthName, startOfMonth, startOfYear, today } from '@/lib/dates';
import Decimal from 'decimal.js';

function StatCard({ title, value, hint, icon, to }: { title: string; value: ReactNode; hint?: ReactNode; icon: ReactNode; to?: string }) {
  const body = (
    <Card className="flex items-start gap-3 p-4 transition-colors hover:border-slate-300">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700">{icon}</div>
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-500">{title}</div>
        <div className="mt-1 text-lg font-semibold text-slate-900">{value}</div>
        {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
      </div>
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export function DashboardPage() {
  const { company } = useCurrentCompany();
  const t = today();
  const drafts = useJournalEntries({ status: 'draft', page: 1, pageSize: 1 });
  const monthPosted = useJournalEntries({ status: 'posted', from: startOfMonth(t), to: t, page: 1, pageSize: 1 });
  const recent = useJournalEntries({ page: 1, pageSize: 8 });
  const accounts = useAccounts();
  const periods = usePeriods(currentYear());
  const tb = useTrialBalance({ from: startOfYear(t), to: t });

  // "Мөнгө" бүлэг (110) байвал түүний эцсийн үлдэгдэл — демо зорилгоор
  const cashRow = tb.data?.rows.find((r) => r.isGroup && /^мөнгө/i.test(r.name));
  const cash = cashRow ? new Decimal(cashRow.closingDebit).minus(cashRow.closingCredit).toFixed(2) : null;
  const currentPeriod = periods.data?.find((p) => p.startDate <= t && t <= p.endDate);
  const openCount = periods.data?.filter((p) => p.status === 'open').length;
  const leafActive = accounts.data?.filter((a) => !a.isGroup && a.isActive).length;

  const loading = (v: ReactNode, q: { isLoading: boolean }) => (q.isLoading ? <Spinner className="size-4" /> : v);

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Хянах самбар"
        subtitle={company?.name}
        actions={
          <LinkButton to="/journal/new" variant="primary" icon={<Plus className="size-4" />}>
            Шинэ бичилт
          </LinkButton>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Мөнгөн хөрөнгө"
          icon={<Wallet className="size-4.5" />}
          value={loading(cash !== null ? <Amount value={cash} /> : '—', tb)}
          hint={`${formatDate(t)}-ны байдлаар`}
          to="/reports/trial-balance"
        />
        <StatCard
          title="Ноорог бичилт"
          icon={<ClipboardList className="size-4.5" />}
          value={loading(drafts.data?.total ?? 0, drafts)}
          hint="Батлагдаагүй бичилтүүд"
          to="/journal?status=draft"
        />
        <StatCard
          title="Энэ сарын батлагдсан бичилт"
          icon={<FileText className="size-4.5" />}
          value={loading(monthPosted.data?.total ?? 0, monthPosted)}
          hint={monthName(Number(t.slice(5, 7)))}
          to="/journal?status=posted"
        />
        <StatCard
          title="Тайлант үе"
          icon={<CalendarDays className="size-4.5" />}
          value={loading(currentPeriod ? (currentPeriod.status === 'open' ? 'Нээлттэй' : 'Хаагдсан') : '—', periods)}
          hint={openCount !== undefined ? `${currentYear()} онд ${openCount} нээлттэй үе` : undefined}
          to="/periods"
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Сүүлийн бичилтүүд</h2>
            <Link to="/journal" className="text-xs font-medium text-blue-700 hover:underline">
              Бүгдийг харах
            </Link>
          </div>
          {recent.error ? (
            <ErrorAlert className="m-4" error={recent.error} />
          ) : recent.isLoading ? (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          ) : !recent.data?.items.length ? (
            <EmptyState title="Бичилт алга">Эхний журналын бичилтээ оруулна уу.</EmptyState>
          ) : (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {recent.data.items.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="py-2 pl-4 whitespace-nowrap text-slate-600 tabular-nums">{formatDate(e.date)}</td>
                    <td className="px-3 py-2">
                      <Link to={`/journal/${e.id}`} className="text-slate-900 hover:text-blue-700 hover:underline">
                        {e.description}
                      </Link>
                      <div className="text-xs text-slate-500">{e.number ?? 'Дугааргүй'}</div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Amount value={e.totalDebit} />
                    </td>
                    <td className="py-2 pr-4 text-right">
                      <StatusBadge status={e.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Түргэн холбоос</h2>
          <ul className="space-y-1 text-sm">
            {[
              { to: '/journal/new', label: 'Журналын бичилт оруулах', icon: Plus },
              { to: '/reports/trial-balance', label: 'Гүйлгээ баланс', icon: Scale },
              { to: '/accounts', label: `Дансны төлөвлөгөө${leafActive !== undefined ? ` (${leafActive} идэвхтэй данс)` : ''}`, icon: ListTree },
              { to: '/periods', label: 'Тайлант үе хаах', icon: CalendarDays },
            ].map((l) => (
              <li key={l.to}>
                <Link to={l.to} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-slate-700 hover:bg-slate-50 hover:text-blue-700">
                  <l.icon className="size-4 text-slate-400" />
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
