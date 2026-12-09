import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronDown, ListTree, Plus, Scale, CalendarDays } from 'lucide-react';
import { useCurrentCompany, useDashboard } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { MonthlyChart } from '@/components/MonthlyChart';
import { Card, ErrorAlert, Input, LinkButton, PageHeader } from '@/components/ui';
import { formatDate, today } from '@/lib/dates';
import { barShare, buildTasks, deltaAmount, deltaPercent, formatDelta } from '@/lib/dashboard';
import Decimal from 'decimal.js';

function Kpi({ title, to, children }: { title: string; to?: string; children: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between text-xs font-medium text-slate-500">
        {title}
        {to && (
          <Link to={to} className="text-blue-700 hover:underline">
            Харах
          </Link>
        )}
      </div>
      {children}
    </Card>
  );
}

const Big = ({ children }: { children: ReactNode }) => <div className="mt-1 text-xl font-semibold text-slate-900">{children}</div>;

function Skeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Ачаалж байна">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-lg bg-slate-100" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-72 rounded-lg bg-slate-100" />
        <div className="h-72 rounded-lg bg-slate-100" />
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { company } = useCurrentCompany();
  const [date, setDate] = useState(today());
  const [showCash, setShowCash] = useState(false);
  const q = useDashboard(date);
  const d = q.data;

  const rows = d?.trend.map((t) => ({ period: t.period, values: { revenue: t.revenue, expense: t.expense, profit: t.profit, cashIn: t.cashIn, cashOut: t.cashOut } })) ?? [];
  const tasks = d ? buildTasks(d.tasks) : [];
  const delta = d ? deltaPercent(d.pnl.month.profit, d.pnl.prevMonth.profit) : null;
  const up = delta !== null && delta >= 0;
  const topMax = d?.topCustomers[0]?.revenue ?? '0';

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Хянах самбар"
        subtitle={company?.name}
        actions={
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <span className="hidden sm:inline">Огноо</span>
              <Input type="date" value={date} max="9999-12-31" onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" aria-label="Тайлант огноо" />
            </label>
            <LinkButton to="/journal/new" variant="primary" icon={<Plus className="size-4" />}>
              Шинэ бичилт
            </LinkButton>
          </div>
        }
      />

      {q.isLoading ? (
        <Skeleton />
      ) : q.error || !d ? (
        <ErrorAlert error={q.error} title="Хянах самбарыг ачаалж чадсангүй" onRetry={() => void q.refetch()} />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi title="Мөнгөн хөрөнгө">
              <Big>
                <Amount value={d.cash.total} />
              </Big>
              <button type="button" onClick={() => setShowCash((v) => !v)} aria-expanded={showCash} className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-blue-700">
                {d.cash.accounts.length} данс <ChevronDown className={`size-3 transition-transform ${showCash ? 'rotate-180' : ''}`} />
              </button>
              {showCash && (
                <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs">
                  {d.cash.accounts.map((a) => (
                    <li key={a.id} className="flex justify-between gap-2 text-slate-600">
                      <span className="truncate">{a.name}</span>
                      <Amount value={a.balance} />
                    </li>
                  ))}
                </ul>
              )}
            </Kpi>
            <Kpi title="Авлага" to="/arap/receivables">
              <Big>
                <Amount value={d.receivable.outstanding} />
              </Big>
              <div className={`mt-1 text-xs ${new Decimal(d.receivable.overdue).gt(0) ? 'font-medium text-red-600' : 'text-slate-500'}`}>
                Хугацаа хэтэрсэн: <Amount value={d.receivable.overdue} className={new Decimal(d.receivable.overdue).gt(0) ? '!text-red-600' : ''} />
              </div>
            </Kpi>
            <Kpi title="Өглөг" to="/arap/payables">
              <Big>
                <Amount value={d.payable.outstanding} />
              </Big>
              <div className={`mt-1 text-xs ${new Decimal(d.payable.overdue).gt(0) ? 'font-medium text-red-600' : 'text-slate-500'}`}>
                Хугацаа хэтэрсэн: <Amount value={d.payable.overdue} className={new Decimal(d.payable.overdue).gt(0) ? '!text-red-600' : ''} />
              </div>
            </Kpi>
            <Kpi title="Энэ сарын ашиг">
              <Big>
                <Amount value={d.pnl.month.profit} />
              </Big>
              <div className="mt-1 flex items-center gap-1 text-xs">
                {delta === null && !new Decimal(d.pnl.prevMonth.profit).isZero() ? (
                  <span className={`inline-flex items-center gap-0.5 font-medium ${deltaAmount(d.pnl.month.profit, d.pnl.prevMonth.profit).gte(0) ? 'text-emerald-700' : 'text-red-600'}`}>
                    {deltaAmount(d.pnl.month.profit, d.pnl.prevMonth.profit).gte(0) ? '+' : ''}
                    <Amount value={deltaAmount(d.pnl.month.profit, d.pnl.prevMonth.profit).toFixed(2)} />
                    <span className="font-normal text-slate-500"> өмнөх сараас (өмнөх сар: <Amount value={d.pnl.prevMonth.profit} />)</span>
                  </span>
                ) : delta === null ? (
                  <span className="text-slate-500">Өмнөх сартай харьцуулах өгөгдөлгүй</span>
                ) : (
                  <span className={`inline-flex items-center gap-0.5 font-medium ${up ? 'text-emerald-700' : 'text-red-600'}`}>
                    {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                    {formatDelta(delta)}
                    <span className="font-normal text-slate-500"> өмнөх сараас</span>
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Орлого <Amount value={d.pnl.month.revenue} /> · Зардал <Amount value={d.pnl.month.expense} />
              </div>
            </Kpi>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-4 lg:col-span-2">
              <MonthlyChart
                title="Орлого, зардал, ашиг — сүүлийн 12 сар"
                bars={[
                  { key: 'revenue', label: 'Орлого', color: 'var(--viz-1)' },
                  { key: 'expense', label: 'Зардал', color: 'var(--viz-2)' },
                ]}
                line={{ key: 'profit', label: 'Ашиг', color: 'var(--viz-3)' }}
                rows={rows}
              />
            </Card>
            <Card className="p-4">
              <MonthlyChart
                title="Мөнгөний орлого, зарлага"
                bars={[
                  { key: 'cashIn', label: 'Орсон', color: 'var(--viz-4)' },
                  { key: 'cashOut', label: 'Гарсан', color: 'var(--viz-5)' },
                ]}
                rows={rows}
                height={240}
              />
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Оны эхнээс ({formatDate(d.date)} хүртэл)</h2>
              <dl className="grid grid-cols-3 gap-3 text-sm">
                {[
                  ['Орлого', d.pnl.ytd.revenue],
                  ['Зардал', d.pnl.ytd.expense],
                  ['Ашиг', d.pnl.ytd.profit],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-slate-500">{k}</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">
                      <Amount value={v} />
                    </dd>
                  </div>
                ))}
              </dl>
              {d.inventoryValue !== null && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="text-xs text-slate-500">Бараа материалын үлдэгдэл</div>
                  <Link to="/inventory/reports/balance" className="mt-0.5 block text-lg font-semibold text-slate-900 hover:text-blue-700">
                    <Amount value={d.inventoryValue} />
                  </Link>
                </div>
              )}
            </Card>

            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Шилдэг 5 харилцагч (оны эхнээс)</h2>
              {d.topCustomers.length === 0 ? (
                <p className="text-sm text-slate-500">Борлуулалт алга.</p>
              ) : (
                <ul className="space-y-2.5">
                  {d.topCustomers.map((c) => (
                    <li key={c.partnerId}>
                      <Link to={`/sales/invoices?partnerId=${c.partnerId}`} className="group block">
                        <div className="flex justify-between gap-2 text-sm">
                          <span className="truncate text-slate-700 group-hover:text-blue-700">{c.name}</span>
                          <Amount value={c.revenue} />
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                          <div className="h-full rounded-full" style={{ width: `${barShare(c.revenue, topMax)}%`, background: 'var(--viz-1)' }} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Хийх ажил</h2>
              {tasks.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-emerald-700">
                  <CheckCircle2 className="size-4" /> Бүх зүйл хэвийн
                </p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {tasks.map((t) => (
                    <li key={t.key}>
                      <Link to={t.to} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-slate-700 hover:bg-slate-50 hover:text-blue-700">
                        <span>{t.label}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.key === 'overdueInvoices' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{t.count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {d.tasks.draftInvoices > 0 && (
                <p className="mt-2 px-2 text-xs text-slate-500">
                  Ноорог нэхэмжлэх: <Link to="/sales/invoices?status=draft" className="text-blue-700 hover:underline">борлуулалт</Link> ·{' '}
                  <Link to="/purchases/invoices?status=draft" className="text-blue-700 hover:underline">худалдан авалт</Link>
                </p>
              )}
            </Card>

            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Түргэн холбоос</h2>
              <ul className="space-y-1 text-sm">
                {[
                  { to: '/journal/new', label: 'Журналын бичилт оруулах', icon: Plus },
                  { to: '/reports/trial-balance', label: 'Гүйлгээ баланс', icon: Scale },
                  { to: '/accounts', label: 'Дансны төлөвлөгөө', icon: ListTree },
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
      )}
    </div>
  );
}
