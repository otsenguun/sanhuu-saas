import { Link } from 'react-router';
import { SubscriptionStatusLabel, formatMoney } from '@sanhuu/shared';
import { useAdminOverview } from '@/api/hooks';
import { Badge, Card, ErrorAlert, PageHeader, PageLoader } from '@/components/ui';
import { STATUS_TONE } from '@/lib/admin';
import { formatDate } from '@/lib/dates';

const Kpi = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <Card className="p-4">
    <div className="text-xs text-slate-500">{label}</div>
    <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</div>
    {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
  </Card>
);

export function AdminOverviewPage() {
  const q = useAdminOverview();
  if (q.isLoading) return <PageLoader />;
  if (q.error || !q.data) return <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />;
  const o = q.data;
  return (
    <div>
      <PageHeader title="Тойм" subtitle="Платформын нэгдсэн үзүүлэлт" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Компани" value={String(o.companies)} />
        <Kpi label="Хэрэглэгч" value={String(o.users)} />
        <Kpi label="MRR (сарын орлого)" value={`${formatMoney(o.mrr)} ₮`} />
        <Kpi label="Төлбөр (30 хоног)" value={`${formatMoney(o.payments30d.amount)} ₮`} hint={`${o.payments30d.count} гүйлгээ`} />
        <Kpi label="Шинэ компани (30 хоног)" value={String(o.newCompanies30d)} />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">Захиалгын төлвөөр</h2>
          <ul className="space-y-1.5 text-sm">
            {Object.entries(o.byStatus).map(([s, n]) => (
              <li key={s} className="flex items-center justify-between">
                <Badge tone={STATUS_TONE[s] ?? 'gray'}>{SubscriptionStatusLabel[s as keyof typeof SubscriptionStatusLabel] ?? s}</Badge>
                <b className="tabular-nums">{n}</b>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">Багцаар (төлдөг)</h2>
          {o.byPlan.length === 0 ? (
            <p className="text-sm text-slate-500">Төлдөг захиалга алга</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {o.byPlan.map((p) => (
                <li key={p.planCode} className="flex items-center justify-between">
                  <span>{p.planName}</span>
                  <b className="tabular-nums">{p.count}</b>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">Удахгүй дуусах туршилт (7 хоног)</h2>
          {o.trialsEndingSoon.length === 0 ? (
            <p className="text-sm text-slate-500">Байхгүй</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {o.trialsEndingSoon.map((t) => (
                <li key={t.companyId} className="flex items-center justify-between gap-2">
                  <Link to={`/admin/companies/${t.companyId}`} className="text-blue-700 hover:underline">
                    {t.companyName}
                  </Link>
                  <span className="text-xs text-slate-500">{formatDate(t.trialEndsAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
