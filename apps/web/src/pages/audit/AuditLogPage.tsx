import { useState } from 'react';
import { useAuditLog, useCurrentCompany, useMembers } from '@/api/hooks';
import type { AuditListQuery } from '@/api/client';
import { Pagination } from '@/components/Pagination';
import { Card, EmptyState, ErrorAlert, Field, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { AUDIT_METHODS, auditActionLabel, formatUbDateTime } from '@/lib/audit-labels';
import { cn } from '@/lib/cn';
import { canViewAuditLog } from '@/lib/permissions';

type Method = (typeof AUDIT_METHODS)[number];

export function AuditLogPage() {
  const { company } = useCurrentCompany();
  const allowed = canViewAuditLog(company?.role);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [userId, setUserId] = useState('');
  const [method, setMethod] = useState<Method | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);

  const query: AuditListQuery = {
    from: from || undefined,
    to: to || undefined,
    userId: userId || undefined,
    method: method || undefined,
    search: debouncedSearch || undefined,
    page,
    pageSize,
  };
  const q = useAuditLog(query);
  const members = useMembers(allowed);

  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  if (!allowed) {
    return (
      <div className="max-w-2xl">
        <PageHeader title="Үйлдлийн түүх" />
        <ErrorAlert error="Энэ хуудсыг зөвхөн эзэмшигч болон ерөнхий нягтлан харна." />
      </div>
    );
  }

  return (
    <div className="max-w-6xl">
      <PageHeader title="Үйлдлийн түүх" subtitle="Компанийн хүрээнд хийгдсэн өөрчлөлтүүд (цагийг Улаанбаатарын цагаар харуулна)" />
      <Card className="mb-3 p-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Эхлэх огноо" htmlFor="al-from">
            <Input id="al-from" type="date" value={from} max={to || undefined} onChange={(e) => filter(setFrom)(e.target.value)} />
          </Field>
          <Field label="Дуусах огноо" htmlFor="al-to">
            <Input id="al-to" type="date" value={to} min={from || undefined} onChange={(e) => filter(setTo)(e.target.value)} />
          </Field>
          <Field label="Хэрэглэгч" htmlFor="al-user">
            <Select id="al-user" value={userId} onChange={(e) => filter(setUserId)(e.target.value)}>
              <option value="">Бүгд</option>
              {members.data?.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Method" htmlFor="al-method">
            <Select id="al-method" value={method} onChange={(e) => filter(setMethod)(e.target.value as Method | '')}>
              <option value="">Бүгд</option>
              {AUDIT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Хайх" htmlFor="al-search">
            <Input
              id="al-search"
              value={search}
              maxLength={100}
              placeholder="үйлдэл, зам"
              onChange={(e) => filter(setSearch)(e.target.value)}
            />
          </Field>
        </div>
      </Card>

      {q.isLoading ? (
        <PageLoader />
      ) : q.error ? (
        <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        q.data && (
          <Card>
            {q.data.items.length === 0 ? (
              <EmptyState title="Бичлэг олдсонгүй" />
            ) : (
              <div className={cn('overflow-x-auto transition-opacity', q.isFetching && 'opacity-60')}>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                      <th className="w-36 px-3 py-2">Огноо</th>
                      <th className="w-48 px-3 py-2">Хэрэглэгч</th>
                      <th className="px-3 py-2">Үйлдэл</th>
                      <th className="px-3 py-2">Зам / ID</th>
                      <th className="w-32 px-3 py-2">IP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {q.data.items.map((e) => {
                      const label = auditActionLabel(e.action);
                      return (
                        <tr key={e.id} className="align-top">
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600 tabular-nums">{formatUbDateTime(e.at)}</td>
                          <td className="px-3 py-2">
                            <div className="text-slate-900">{e.userName ?? '—'}</div>
                            {e.userEmail && <div className="text-xs text-slate-500">{e.userEmail}</div>}
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-900">{label}</div>
                            {label !== e.action && <div className="font-mono text-[11px] text-slate-400">{e.action}</div>}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600">
                            {e.path && <div className="font-mono break-all">{e.path}</div>}
                            {e.entityId && <div className="font-mono text-slate-400 break-all">{e.entityId}</div>}
                            {!e.path && !e.entityId && '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs text-slate-600">{e.ip ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              total={q.data.total}
              page={q.data.page}
              pageSize={q.data.pageSize}
              unitFrom="бичлэгээс"
              onPage={setPage}
              onPageSize={(s) => {
                setPageSize(s);
                setPage(1);
              }}
            />
          </Card>
        )
      )}
    </div>
  );
}
