import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CircleCheck, CircleExclamationPoint, Plus, Repeat, Zap } from 'lucide-react';
import { RecurringFrequencyLabel, type RecurringGenerateResult } from '@sanhuu/shared';
import { useCurrentCompany, useGenerateRecurringEntries, useRecurringDue, useRecurringEntries } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, Input, LinkButton, PageHeader, PageLoader } from '@/components/ui';
import { formatDate, isValidIsoDate, today } from '@/lib/dates';
import { dayOfMonthLabel } from '@/lib/recurring';
import { canWriteLedger } from '@/lib/permissions';
import { cn } from '@/lib/cn';

export function RecurringListPage() {
  const navigate = useNavigate();
  const { company } = useCurrentCompany();
  const canEdit = canWriteLedger(company?.role);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [asOf, setAsOf] = useState(today());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<RecurringGenerateResult | null>(null);

  const listQ = useRecurringEntries(includeInactive);
  const asOfValid = isValidIsoDate(asOf);
  const dueQ = useRecurringDue(asOfValid ? asOf : today());
  const generate = useGenerateRecurringEntries();

  const items = listQ.data ?? [];
  const due = dueQ.data ?? [];
  const nameOf = (id: string) => items.find((r) => r.id === id)?.name ?? due.find((d) => d.recurringEntryId === id)?.name ?? '—';
  const activeSelected = [...selected].filter((id) => items.some((r) => r.id === id && r.isActive));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const runGenerate = async () => {
    if (!asOfValid) return;
    setResult(null);
    const res = await generate.mutateAsync({ asOf, ...(activeSelected.length > 0 ? { ids: activeSelected } : {}) });
    setResult(res);
  };

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Давтагдах бичилт"
        subtitle="Сар, улирал, жилээр давтагдах журналын загвар"
        actions={
          canEdit && (
            <LinkButton to="/journal/recurring/new" variant="primary" icon={<Plus className="size-4" />}>
              Шинэ
            </LinkButton>
          )
        }
      />

      <Card className="mb-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Хугацаа болсон</h2>
              <p className="text-xs text-slate-500">Үүсээгүй давталтууд (сонгосон огноо хүртэл)</p>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">Огноо хүртэл</span>
              <Input type="date" value={asOf} invalid={!asOfValid} onChange={(e) => setAsOf(e.target.value)} className="w-44" />
            </label>
          </div>
          {canEdit && (
            <Button
              variant="primary"
              write
              icon={<Zap className="size-4" />}
              loading={generate.isPending}
              disabled={!asOfValid || (due.length === 0 && activeSelected.length === 0)}
              onClick={() => void runGenerate().catch(() => undefined)}
            >
              {activeSelected.length > 0 ? `Үүсгэх (сонгосон ${activeSelected.length})` : 'Үүсгэх'}
            </Button>
          )}
        </div>
        {dueQ.isLoading ? (
          <PageLoader />
        ) : dueQ.error ? (
          <ErrorAlert className="m-3" error={dueQ.error} onRetry={() => void dueQ.refetch()} />
        ) : due.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">{formatDate(asOf)} хүртэл үүсгэх давталт алга.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-28 px-3 py-2">Огноо</th>
                  <th className="w-56 px-3 py-2">Нэр</th>
                  <th className="px-3 py-2">Тайлбар</th>
                  <th className="w-36 px-3 py-2 text-right">Дүн</th>
                  <th className="w-28 px-3 py-2">Төлөв</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {due.map((d) => (
                  <tr key={`${d.recurringEntryId}:${d.occurrenceDate}`}>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(d.occurrenceDate)}</td>
                    <td className="truncate px-3 py-1.5">
                      <Link to={`/journal/recurring/${d.recurringEntryId}`} className="hover:text-blue-700 hover:underline">
                        {d.name}
                      </Link>
                    </td>
                    <td className="truncate px-3 py-1.5 text-slate-600">{d.description}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={d.amount} />
                    </td>
                    <td className="px-3 py-1.5">
                      <Badge tone={d.autoPost ? 'green' : 'amber'}>{d.autoPost ? 'Шууд батлах' : 'Ноорог'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {generate.error ? <ErrorAlert className="m-3" error={generate.error} /> : null}
        {result && (
          <div className="space-y-3 border-t border-slate-200 p-3 text-sm" aria-live="polite">
            {result.created.length === 0 && result.errors.length === 0 && <p className="text-slate-500">Шинээр үүсгэх давталт олдсонгүй.</p>}
            {result.created.length > 0 && (
              <div>
                <div className="mb-1 flex items-center gap-1.5 font-medium text-emerald-700">
                  <CircleCheck className="size-4" /> Үүссэн бичилт: {result.created.length}
                </div>
                <ul className="space-y-0.5">
                  {result.created.map((c) => (
                    <li key={c.journalEntryId} className="flex flex-wrap gap-x-3 text-slate-700">
                      <span className="tabular-nums">{formatDate(c.occurrenceDate)}</span>
                      <span>{nameOf(c.recurringEntryId)}</span>
                      <Link to={`/journal/${c.journalEntryId}`} className="font-mono text-xs text-blue-700 hover:underline">
                        {c.number ?? 'ноорог'}
                      </Link>
                      <Badge tone={c.status === 'posted' ? 'green' : 'amber'}>{c.status === 'posted' ? 'Батлагдсан' : 'Ноорог'}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.errors.length > 0 && (
              <div>
                <div className="mb-1 flex items-center gap-1.5 font-medium text-red-700">
                  <CircleExclamationPoint className="size-4" /> Алдаатай: {result.errors.length}
                </div>
                <ul className="space-y-0.5">
                  {result.errors.map((e) => (
                    <li key={`${e.recurringEntryId}:${e.occurrenceDate}`} className="text-red-700">
                      <span className="tabular-nums">{formatDate(e.occurrenceDate)}</span> · {nameOf(e.recurringEntryId)}: {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-3">
          <h2 className="text-sm font-semibold text-slate-900">Загварууд</h2>
          <Checkbox label="Идэвхгүйг харуулах" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
        </div>
        {listQ.isLoading ? (
          <PageLoader />
        ) : listQ.error ? (
          <ErrorAlert className="m-3" error={listQ.error} onRetry={() => void listQ.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Давтагдах бичилт алга" icon={<Repeat className="size-8" />}>
            Түрээс, элэгдэл зэрэг тогтмол журналын загвараа үүсгэнэ үү.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  {canEdit && <th className="w-8 px-3 py-2" />}
                  <th className="px-3 py-2">Нэр</th>
                  <th className="w-28 px-3 py-2">Давтамж</th>
                  <th className="w-40 px-3 py-2">Өдөр</th>
                  <th className="w-32 px-3 py-2 text-right">Дүн</th>
                  <th className="w-28 px-3 py-2">Дараагийн</th>
                  <th className="w-28 px-3 py-2">Сүүлд үүссэн</th>
                  <th className="w-16 px-3 py-2 text-right">Тоо</th>
                  <th className="w-32 px-3 py-2">Батлах</th>
                  <th className="w-28 px-3 py-2">Төлөв</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => navigate(`/journal/recurring/${r.id}`)}
                    className={cn('cursor-pointer hover:bg-blue-50/50', !r.isActive && 'text-slate-500')}
                  >
                    {canEdit && (
                      <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`${r.name} сонгох`}
                          disabled={!r.isActive}
                          checked={selected.has(r.id)}
                          onChange={() => toggle(r.id)}
                          className="size-4 rounded border-slate-300 text-blue-700"
                        />
                      </td>
                    )}
                    <td className="truncate px-3 py-1.5">
                      <Link to={`/journal/recurring/${r.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-blue-700 hover:underline">
                        {r.name}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{RecurringFrequencyLabel[r.frequency]}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{dayOfMonthLabel(r.dayOfMonth)}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.amount} />
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{r.nextDate ? formatDate(r.nextDate) : '—'}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{r.lastGeneratedDate ? formatDate(r.lastGeneratedDate) : '—'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.generatedCount}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={r.autoPost ? 'green' : 'amber'}>{r.autoPost ? 'Шууд батлах' : 'Ноорог'}</Badge>
                    </td>
                    <td className="px-3 py-1.5">
                      <Badge tone={r.isActive ? 'green' : 'gray'}>{r.isActive ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
