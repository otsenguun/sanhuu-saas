import { Link, useSearchParams } from 'react-router';
import { TriangleAlert } from 'lucide-react';
import type { AgingBucketTotals, PartnerLedger } from '@sanhuu/shared';
import { useArapSummary } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { Card, ErrorAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { arapListPath } from '@/lib/arap';
import { cn } from '@/lib/cn';
import { isValidIsoDate, today } from '@/lib/dates';

const BUCKETS: { key: keyof AgingBucketTotals; label: string }[] = [
  { key: 'current', label: 'Хугацаа болоогүй' },
  { key: 'd1_30', label: '1–30 хоног' },
  { key: 'd31_60', label: '31–60 хоног' },
  { key: 'd61_90', label: '61–90 хоног' },
  { key: 'over90', label: '90+ хоног' },
];

type SideData = NonNullable<ReturnType<typeof useArapSummary>['data']>['receivable'];

function SideCard({ side, data }: { side: PartnerLedger; data: SideData }) {
  const rec = side === 'receivable';
  const max = Math.max(1, ...BUCKETS.map((b) => Number(data.aging[b.key])));
  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-semibold text-slate-900">{rec ? 'Авлага' : 'Өглөг'}</h2>
        <Link to={arapListPath(side)} className="text-sm text-blue-700 hover:underline">
          Жагсаалт харах
        </Link>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-slate-500">Үлдэгдэл</dt>
          <dd className="text-xl font-semibold text-slate-900">
            <Amount value={data.outstanding} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Хугацаа хэтэрсэн</dt>
          <dd className={cn('text-xl font-semibold', Number(data.overdue) > 0 ? 'text-red-700' : 'text-slate-900')}>
            <Amount value={data.overdue} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Тулгагдаагүй {rec ? 'төлбөр, урьдчилгаа' : 'төлөлт, урьдчилгаа'}</dt>
          <dd className="font-medium">
            <Amount value={data.unappliedCredits} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Нээлттэй мөр / харилцагч</dt>
          <dd className="font-medium">
            {data.openItemCount} / {data.partnerCount}
          </dd>
        </div>
      </dl>

      <h3 className="mt-5 mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Насжилт</h3>
      <ul className="space-y-1.5">
        {BUCKETS.map((b) => (
          <li key={b.key} className="grid grid-cols-[8rem_1fr_7rem] items-center gap-2 text-sm">
            <span className="text-slate-600">{b.label}</span>
            <span className="h-2 rounded bg-slate-100">
              <span
                className={cn('block h-2 rounded', b.key === 'current' ? 'bg-blue-600' : b.key === 'over90' ? 'bg-red-600' : 'bg-amber-500')}
                style={{ width: `${(Number(data.aging[b.key]) / max) * 100}%` }}
              />
            </span>
            <span className="text-right">
              <Amount value={data.aging[b.key]} />
            </span>
          </li>
        ))}
      </ul>

      <h3 className="mt-5 mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Тэргүүлэх харилцагчид</h3>
      {data.topPartners.length === 0 ? (
        <p className="text-sm text-slate-500">Үлдэгдэлтэй харилцагч алга</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {data.topPartners.map((p) => (
              <tr key={p.partnerId} className="border-t border-slate-100">
                <td className="py-1.5">
                  <Link to={`${arapListPath(side)}?partnerId=${p.partnerId}`} className="hover:text-blue-700 hover:underline">
                    {p.partnerName}
                  </Link>
                </td>
                <td className="py-1.5 text-right text-red-700">
                  <Amount value={p.overdue} blankZero />
                </td>
                <td className="py-1.5 text-right font-medium">
                  <Amount value={p.outstanding} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function ArapOverviewPage() {
  const [params, setParams] = useSearchParams();
  const date = isValidIsoDate(params.get('date')) ? params.get('date')! : today();
  const { data, isLoading, error, refetch } = useArapSummary(date);

  return (
    <div className="max-w-7xl">
      <PageHeader title="Авлага / Өглөг" subtitle="Харилцагчаар нээлттэй тооцооны нэгтгэл" />
      <label className="mb-4 flex w-44 flex-col gap-1">
        <span className="text-xs font-medium text-slate-700">Огноо (байдлаар)</span>
        <Input type="date" value={date} onChange={(e) => setParams(e.target.value ? { date: e.target.value } : {}, { replace: true })} />
      </label>
      {isLoading ? (
        <PageLoader />
      ) : error ? (
        <ErrorAlert error={error} onRetry={() => void refetch()} />
      ) : data ? (
        <div className="space-y-4">
          {data.unassignedLines > 0 && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Харилцагчгүй тооцооны дансны мөр <b>{data.unassignedLines}</b> — журналд харилцагч оноох.{' '}
                <Link to="/journal" className="font-medium underline">
                  Журнал руу очих
                </Link>
              </span>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <SideCard side="receivable" data={data.receivable} />
            <SideCard side="payable" data={data.payable} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
