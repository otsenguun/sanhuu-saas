import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Building, Download, Plus, Search } from 'lucide-react';
import { CompanyRoleLabel, CreateCompanyInput, SubscriptionStatusLabel, type CompanyOverviewRow } from '@sanhuu/shared';
import { useCompanies, useCompaniesOverview, useCreateCompany } from '@/api/hooks';
import { useSession } from '@/auth/session-context';
import { Logo } from '@/layout/Logo';
import { UserMenu } from '@/layout/AppLayout';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, Field, Input, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { Amount } from '@/components/ledger';
import { currentYear, monthName, today } from '@/lib/dates';
import { OVERVIEW_SORT_LABEL, buildTaskBadges, filterRows, formatClosedPeriod, isNegative, isPositive, sortRows, subscriptionWarning, type OverviewSort } from '@/lib/practice';
import { cn } from '@/lib/cn';

type FormIn = z.input<typeof CreateCompanyInput>;
type FormOut = z.output<typeof CreateCompanyInput>;

function CreateCompanyForm({ onCancel, onCreated }: { onCancel?: () => void; onCreated: (id: string) => void }) {
  const create = useCreateCompany();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(CreateCompanyInput),
    defaultValues: { name: '', registrationNumber: '', isVatPayer: false, fiscalYearStartMonth: 1, startYear: currentYear() },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const company = await create.mutateAsync({ ...values, name: values.name.trim() });
      onCreated(company.id);
    } catch {
      /* create.error-оор харуулна */
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Компанийн нэр" htmlFor="name" error={errors.name?.message} required className="sm:col-span-2">
          <Input id="name" placeholder="Жишээ: Сайн Сан ХХК" autoFocus invalid={!!errors.name} {...register('name')} />
        </Field>
        <Field
          label="Регистрийн дугаар"
          htmlFor="registrationNumber"
          error={errors.registrationNumber?.message}
          hint="Хуулийн этгээдийн 7 оронтой регистр"
          required
        >
          <Input
            id="registrationNumber"
            inputMode="numeric"
            maxLength={7}
            placeholder="1234567"
            invalid={!!errors.registrationNumber}
            {...register('registrationNumber')}
          />
        </Field>
        <Field label="Тайлант жил эхлэх сар" htmlFor="fiscalYearStartMonth" error={errors.fiscalYearStartMonth?.message}>
          <Select id="fiscalYearStartMonth" {...register('fiscalYearStartMonth', { setValueAs: (v) => Number(v) })}>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {monthName(i + 1)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Бүртгэл эхлэх он" htmlFor="startYear" error={errors.startYear?.message} hint="Анхны тайлант үеүд энэ онд үүснэ" required>
          <Input
            id="startYear"
            type="number"
            min={2000}
            max={2100}
            invalid={!!errors.startYear}
            {...register('startYear', { valueAsNumber: true })}
          />
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox label="НӨАТ төлөгч" {...register('isVatPayer')} />
        </div>
      </div>
      <ErrorAlert error={create.error} />
      <p className="text-xs text-slate-500">Компани үүсэхэд стандарт дансны төлөвлөгөө болон тайлант үеүд автоматаар үүснэ.</p>
      <div className="flex justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Болих</Button>}
        <Button type="submit" variant="primary" loading={create.isPending} icon={<Plus className="size-4" />}>
          Компани үүсгэх
        </Button>
      </div>
    </form>
  );
}

function SubscriptionCell({ sub }: { sub: CompanyOverviewRow['subscription'] }) {
  if (!sub) return <span className="text-slate-400">—</span>;
  const warn = subscriptionWarning(sub);
  return (
    <Badge tone={warn ? 'amber' : 'green'}>
      {SubscriptionStatusLabel[sub.status]}
      {sub.daysLeft !== null && ` · ${sub.daysLeft} хоног`}
    </Badge>
  );
}

function OverviewTable({ rows, onSelect }: { rows: CompanyOverviewRow[]; onSelect: (id: string, to?: string) => void }) {
  const { companyId } = useSession();
  const num = 'px-3 py-2 text-right';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1100px] text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Компани</th>
            <th className="px-3 py-2 text-left font-medium">Эрх</th>
            <th className="px-3 py-2 text-left font-medium">Захиалга</th>
            <th className={`${num} font-medium`}>Мөнгө</th>
            <th className={`${num} font-medium`}>Авлага (хэтэрсэн)</th>
            <th className={`${num} font-medium`}>Өглөг (хэтэрсэн)</th>
            <th className={`${num} font-medium`}>Сарын ашиг</th>
            <th className="px-3 py-2 text-left font-medium">Анхаарах зүйл</th>
            <th className="px-3 py-2 text-left font-medium">Сүүлд хаасан үе</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const m = r.metrics;
            const badges = buildTaskBadges(m?.tasks);
            return (
              <tr
                key={r.company.id}
                onClick={() => onSelect(r.company.id)}
                className={cn('cursor-pointer hover:bg-slate-50', r.company.id === companyId && 'bg-blue-50/50')}
              >
                <td className="px-3 py-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(r.company.id);
                    }}
                    className="block text-left font-medium text-slate-900 hover:underline"
                  >
                    {r.company.name}
                  </button>
                  <div className="text-xs text-slate-500">РД: {r.company.registrationNumber}</div>
                </td>
                <td className="px-3 py-2 text-xs text-slate-600">{CompanyRoleLabel[r.company.role]}</td>
                <td className="px-3 py-2">
                  <SubscriptionCell sub={r.subscription} />
                </td>
                {m ? (
                  <>
                    <td className={num}>
                      <Amount value={m.cash} />
                    </td>
                    <td className={num}>
                      <Amount value={m.receivable.outstanding} />
                      <div className={cn('text-xs', isPositive(m.receivable.overdue) ? 'font-medium text-red-600' : 'text-slate-400')}>
                        (<Amount value={m.receivable.overdue} />)
                      </div>
                    </td>
                    <td className={num}>
                      <Amount value={m.payable.outstanding} />
                      <div className={cn('text-xs', isPositive(m.payable.overdue) ? 'font-medium text-red-600' : 'text-slate-400')}>
                        (<Amount value={m.payable.overdue} />)
                      </div>
                    </td>
                    <td className={cn(num, isNegative(m.monthProfit) && 'text-red-600')}>
                      <Amount value={m.monthProfit} />
                    </td>
                    <td className="px-3 py-2">
                      {badges.length === 0 ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {badges.map((b) => (
                            <button
                              key={b.key}
                              type="button"
                              title={b.title}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelect(r.company.id, b.to);
                              }}
                              className="rounded focus:outline-2 focus:outline-blue-600"
                            >
                              <Badge tone={b.key === 'overdueInvoices' ? 'red' : 'amber'}>
                                {b.label}: {b.count}
                              </Badge>
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-slate-600">{formatClosedPeriod(m.lastClosedPeriod)}</td>
                  </>
                ) : (
                  <td colSpan={6} className="px-3 py-2 text-sm text-red-600">
                    {r.error ?? 'Үзүүлэлт тооцоолж чадсангүй'}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CompanySelectPage() {
  const { data: companies, isLoading, error, refetch } = useCompanies();
  const { selectCompany } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [showForm, setShowForm] = useState(false);
  const [date, setDate] = useState(today());
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<OverviewSort>('name');
  const overview = useCompaniesOverview(date);

  /** Компани сонгоод (анхдагчаар самбар руу) шилжинэ */
  const choose = (id: string, to = '/') => {
    selectCompany(id);
    navigate(to, { replace: to === '/' });
  };

  const rows = useMemo(() => sortRows(filterRows(overview.data?.rows ?? [], search), sort), [overview.data, search, sort]);

  const exportXlsx = async () => {
    const { exportToXlsx } = await import('@/lib/export-xlsx');
    await exportToXlsx({
      title: 'Бүх компанийн самбар',
      period: `Огноо: ${date}`,
      fileSuffix: [date],
      columns: [
        { header: 'Компани', key: 'name', width: 34 },
        { header: 'Регистр', key: 'reg', width: 12 },
        { header: 'Эрх', key: 'role', width: 18 },
        { header: 'Захиалга', key: 'sub', width: 22 },
        { header: 'Мөнгө', key: 'cash', type: 'money' },
        { header: 'Авлага', key: 'ar', type: 'money' },
        { header: 'Хэтэрсэн авлага', key: 'arOver', type: 'money' },
        { header: 'Өглөг', key: 'ap', type: 'money' },
        { header: 'Хэтэрсэн өглөг', key: 'apOver', type: 'money' },
        { header: 'Сарын ашиг', key: 'profit', type: 'money' },
        { header: 'Анхаарах зүйл', key: 'tasks', width: 40 },
        { header: 'Сүүлд хаасан үе', key: 'closed', width: 16 },
        { header: 'Алдаа', key: 'error', width: 30 },
      ],
      rows: rows.map((r) => ({
        values: {
          name: r.company.name,
          reg: r.company.registrationNumber,
          role: CompanyRoleLabel[r.company.role],
          sub: r.subscription
            ? `${SubscriptionStatusLabel[r.subscription.status]}${r.subscription.daysLeft !== null ? ` (${r.subscription.daysLeft} хоног)` : ''}`
            : '',
          cash: r.metrics?.cash,
          ar: r.metrics?.receivable.outstanding,
          arOver: r.metrics?.receivable.overdue,
          ap: r.metrics?.payable.outstanding,
          apOver: r.metrics?.payable.overdue,
          profit: r.metrics?.monthProfit,
          tasks: buildTaskBadges(r.metrics?.tasks)
            .map((b) => `${b.label}: ${b.count}`)
            .join(', '),
          closed: r.metrics ? formatClosedPeriod(r.metrics.lastClosedPeriod) : '',
          error: r.error ?? '',
        },
      })),
    });
  };

  const hasCompanies = (companies?.length ?? 0) > 0;
  const formVisible = showForm || (!isLoading && !error && !hasCompanies);

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-6">
        <Logo />
        <UserMenu />
      </header>
      <div className={cn('mx-auto px-4 py-10', hasCompanies ? 'max-w-7xl' : 'max-w-2xl')}>
        <h1 className="text-xl font-semibold text-slate-900">Бүх компани</h1>
        <p className="mt-1 text-sm text-slate-500">Мөр дээр дарж компаниа сонгоно уу, эсвэл шинээр бүртгэнэ үү.</p>

        <div className="mt-6 space-y-6">
          {isLoading ? (
            <PageLoader />
          ) : error ? (
            <ErrorAlert error={error} onRetry={() => void refetch()} />
          ) : hasCompanies ? (
            <Card>
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-slate-400" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Нэр эсвэл регистр хайх"
                    aria-label="Хайх"
                    className="w-64 pl-8"
                  />
                </div>
                <Select value={sort} onChange={(e) => setSort(e.target.value as OverviewSort)} aria-label="Эрэмбэлэх" className="w-52">
                  {(Object.keys(OVERVIEW_SORT_LABEL) as OverviewSort[]).map((k) => (
                    <option key={k} value={k}>
                      {OVERVIEW_SORT_LABEL[k]}
                    </option>
                  ))}
                </Select>
                <Input
                  type="date"
                  value={date}
                  max="9999-12-31"
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                  aria-label="Тайлант огноо"
                  className="w-40"
                />
                <div className="ml-auto">
                  <Button icon={<Download className="size-4" />} onClick={() => void exportXlsx()} disabled={rows.length === 0}>
                    Excel
                  </Button>
                </div>
              </div>
              {overview.isLoading ? (
                <PageLoader />
              ) : overview.error ? (
                <div className="p-3">
                  <ErrorAlert error={overview.error} onRetry={() => void overview.refetch()} />
                </div>
              ) : rows.length === 0 ? (
                <EmptyState title="Хайлтад тохирох компани олдсонгүй" icon={<Building className="size-8" />} />
              ) : (
                <OverviewTable rows={rows} onSelect={choose} />
              )}
              {overview.data?.truncated && <p className="border-t border-slate-100 p-3 text-xs text-amber-700">Компанийн тоо хэт олон тул эхний хэсгийг л харуулж байна.</p>}
            </Card>
          ) : (
            <Card>
              <EmptyState title="Танд бүртгэлтэй компани алга" icon={<Building className="size-8" />}>
                Доорх маягтаар анхны компаниа үүсгэнэ үү.
              </EmptyState>
            </Card>
          )}

          {formVisible ? (
            <Card className="mx-auto max-w-2xl p-5">
              <h2 className="mb-4 text-base font-semibold text-slate-900">Шинэ компани үүсгэх</h2>
              <CreateCompanyForm
                onCancel={hasCompanies ? () => setShowForm(false) : undefined}
                onCreated={(id) => {
                  toast.success('Компани амжилттай үүслээ');
                  choose(id);
                }}
              />
            </Card>
          ) : (
            !isLoading &&
            !error && (
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setShowForm(true)}>
                Шинэ компани үүсгэх
              </Button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
