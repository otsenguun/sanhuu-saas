import { useState } from 'react';
import { useNavigate } from 'react-router';
import { SubscriptionStatus, SubscriptionStatusLabel } from '@sanhuu/shared';
import { useAdminCompanies, useBillingPlans } from '@/api/hooks';
import { Badge, Card, EmptyState, ErrorAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { Pagination } from '@/components/Pagination';
import { STATUS_TONE } from '@/lib/admin';
import { formatDate } from '@/lib/dates';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export function AdminCompaniesPage() {
  const navigate = useNavigate();
  const plans = useBillingPlans();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [planCode, setPlanCode] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const debounced = useDebouncedValue(search);
  const q = useAdminCompanies({
    search: debounced || undefined,
    status: (status || undefined) as SubscriptionStatus | undefined,
    planCode: planCode || undefined,
    page,
    pageSize,
  });
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  return (
    <div>
      <PageHeader title="Компаниуд" />
      <div className="mb-3 flex flex-wrap gap-2">
        <Input className="w-64" placeholder="Нэр, регистр, эзэмшигчийн имэйл" value={search} onChange={(e) => reset(setSearch)(e.target.value)} aria-label="Хайх" />
        <Select className="w-44" value={status} onChange={(e) => reset(setStatus)(e.target.value)} aria-label="Төлөв">
          <option value="">Бүх төлөв</option>
          {SubscriptionStatus.options.map((s) => (
            <option key={s} value={s}>
              {SubscriptionStatusLabel[s]}
            </option>
          ))}
        </Select>
        <Select className="w-44" value={planCode} onChange={(e) => reset(setPlanCode)(e.target.value)} aria-label="Багц">
          <option value="">Бүх багц</option>
          {plans.data?.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>
      {q.isLoading ? (
        <PageLoader />
      ) : q.error || !q.data ? (
        <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <EmptyState title="Компани олдсонгүй" />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {['Нэр', 'Регистр', 'Эзэмшигч', 'Гишүүд', 'Багц', 'Төлөв', 'Дуусах', 'Идэвх (30х)'].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {q.data.items.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/admin/companies/${c.id}`)}>
                  <td className="px-3 py-2 font-medium text-blue-700">{c.name}</td>
                  <td className="px-3 py-2">{c.registrationNumber}</td>
                  <td className="px-3 py-2">{c.ownerEmail}</td>
                  <td className="px-3 py-2 tabular-nums">{c.memberCount}</td>
                  <td className="px-3 py-2">{c.planName ?? '—'}</td>
                  <td className="px-3 py-2">{c.status ? <Badge tone={STATUS_TONE[c.status] ?? 'gray'}>{SubscriptionStatusLabel[c.status]}</Badge> : '—'}</td>
                  <td className="px-3 py-2">{formatDate(c.endsAt)}</td>
                  <td className="px-3 py-2 tabular-nums">{c.activity30d}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination total={q.data.total} page={page} pageSize={pageSize} unitFrom="компаниас" onPage={setPage} onPageSize={reset(setPageSize)} />
        </Card>
      )}
    </div>
  );
}
