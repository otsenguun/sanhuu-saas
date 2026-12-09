import { ExportButtons, fetchAllPages } from '@/components/ExportButtons';
import { api } from '@/api';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Wand2 } from 'lucide-react';
import { SettlementKindLabel, type OpenItem, type PartnerLedger } from '@sanhuu/shared';
import {
  useAccounts,
  useAutoSettle,
  useCurrentCompany,
  useDeleteSettlement,
  useOpenItem,
  useOpenItems,
} from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { Pagination } from '@/components/Pagination';
import { PartnerPicker } from '@/components/PartnerPicker';
import { useToast } from '@/components/toast-context';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorAlert, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { documentLink, isIncreaseItem } from '@/lib/arap';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/dates';
import { canWriteInvoicing } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { SettleDialog } from './SettleDialog';

export const ReceivablesPage = () => <OpenItemsPage side="receivable" />;
export const PayablesPage = () => <OpenItemsPage side="payable" />;

function StatusBadge({ item }: { item: Pick<OpenItem, 'status' | 'settled'> }) {
  if (item.status === 'settled') return <Badge tone="green">Хаагдсан</Badge>;
  return Number(item.settled) > 0 ? <Badge tone="amber">Хэсэгчлэн</Badge> : <Badge tone="blue">Нээлттэй</Badge>;
}

function OpenItemsPage({ side }: { side: PartnerLedger }) {
  const rec = side === 'receivable';
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const toast = useToast();
  const accountsQ = useAccounts();
  const auto = useAutoSettle();

  const partnerId = params.get('partnerId') ?? '';
  const accountId = params.get('accountId') ?? '';
  const status = (params.get('status') ?? 'open') as 'open' | 'settled' | 'all';
  const direction = (params.get('direction') ?? 'all') as 'increase' | 'decrease' | 'all';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const overdueOnly = params.get('overdue') === 'true';
  const page = Number(params.get('page') ?? '1') || 1;
  const pageSize = Number(params.get('pageSize') ?? '50') || 50;
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const search = useDebouncedValue(searchText, 300);

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const query = useMemo(
    () => ({
      side,
      status,
      direction,
      page,
      pageSize,
      ...(partnerId ? { partnerId } : {}),
      ...(accountId ? { accountId } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(overdueOnly ? { overdue: 'true' as const } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
    }),
    [side, status, direction, page, pageSize, partnerId, accountId, from, to, overdueOnly, search],
  );
  const { data, isLoading, error, refetch, isFetching } = useOpenItems(query);
  const ledgerAccounts = (accountsQ.data ?? []).filter((a) => a.partnerLedger === side && !a.isGroup);

  const [settleItem, setSettleItem] = useState<OpenItem | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [autoOpen, setAutoOpen] = useState(false);

  const runAuto = async () => {
    try {
      const r = await auto.mutateAsync({ partnerId, side, ...(accountId ? { accountId } : {}) });
      toast.success(r.created > 0 ? `${r.created} тулгалт автоматаар хийгдлээ` : 'Тулгах мөр олдсонгүй');
      setAutoOpen(false);
    } catch {
      /* ConfirmDialog алдааг харуулна */
    }
  };

  const title = rec ? 'Авлагын жагсаалт' : 'Өглөгийн жагсаалт';
  const totals = data?.totals;

  return (
    <div className="max-w-7xl">
      <PageHeader
        title={title}
        subtitle={`${rec ? 'Худалдан авагчийн' : 'Нийлүүлэгчийн'} нээлттэй тооцоо (бүх эх үүсвэрийн журналын мөр)`}
        actions={
          <>
            <ExportButtons
              disabled={!data || data.items.length === 0}
              getTable={async () => {
                const all = await fetchAllPages((p, ps) => api.listOpenItems({ ...query, page: p, pageSize: ps }));
                return {
                  title,
                  period: from || to ? `${from ? formatDate(from) : ''} – ${to ? formatDate(to) : ''}` : undefined,
                  fileSuffix: [from, to],
                  columns: [
                    { header: 'Огноо', key: 'date', type: 'date' as const },
                    { header: 'Бичилт', key: 'entry', width: 14 },
                    { header: 'Баримт', key: 'doc', width: 18 },
                    { header: 'Харилцагч', key: 'partner', width: 30 },
                    { header: 'Данс', key: 'acc', width: 10 },
                    { header: 'Гүйлгээний утга', key: 'desc', width: 40 },
                    { header: 'Төлөх хугацаа', key: 'due', type: 'date' as const },
                    { header: 'Дүн', key: 'amount', type: 'money' as const },
                    { header: 'Хаагдсан', key: 'settled', type: 'money' as const },
                    { header: 'Үлдэгдэл', key: 'remaining', type: 'money' as const },
                    { header: 'Төлөв', key: 'status', width: 12 },
                  ],
                  rows: all.map((i) => ({
                    values: {
                      date: i.date,
                      entry: i.entryNumber,
                      doc: documentLink(i).label,
                      partner: i.partnerName,
                      acc: i.accountCode,
                      desc: i.description,
                      due: i.dueDate,
                      amount: i.amount,
                      settled: i.settled,
                      remaining: i.remaining,
                      status: i.status === 'settled' ? 'Хаагдсан' : Number(i.settled) > 0 ? 'Хэсэгчлэн' : 'Нээлттэй',
                    },
                  })),
                };
              }}
            />
            {canEdit && (
              <Button
                icon={<Wand2 className="size-4" />}
                disabled={!partnerId}
                title={partnerId ? undefined : 'Эхлээд харилцагч сонгоно уу'}
                onClick={() => setAutoOpen(true)}
              >
                Автоматаар тулгах
              </Button>
            )}
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <label className="flex w-60 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Харилцагч</span>
            <PartnerPicker value={partnerId} allowCreate={false} placeholder="Бүгд" onChange={(p) => setParam({ partnerId: p?.id ?? '' })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Данс</span>
            <Select value={accountId} onChange={(e) => setParam({ accountId: e.target.value })}>
              <option value="">Бүгд</option>
              {ledgerAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} {a.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select value={status} onChange={(e) => setParam({ status: e.target.value === 'open' ? '' : e.target.value })}>
              <option value="open">Нээлттэй</option>
              <option value="settled">Хаагдсан</option>
              <option value="all">Бүгд</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Чиглэл</span>
            <Select value={direction} onChange={(e) => setParam({ direction: e.target.value === 'all' ? '' : e.target.value })}>
              <option value="all">Бүгд</option>
              <option value="increase">{rec ? 'Нэхэмжилсэн (өсөлт)' : 'Өр үүссэн (өсөлт)'}</option>
              <option value="decrease">{rec ? 'Төлбөр, буцаалт (бууралт)' : 'Төлөлт, буцаалт (бууралт)'}</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Огноо (эхлэх)</span>
            <Input type="date" className="w-40" value={from} onChange={(e) => setParam({ from: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Огноо (дуусах)</span>
            <Input type="date" className="w-40" value={to} onChange={(e) => setParam({ to: e.target.value })} />
          </label>
          <label className="flex w-52 flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <Input
              placeholder="Харилцагч, дугаар, утга"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                if (params.get('page')) setParam({ page: '' });
              }}
            />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input type="checkbox" className="size-4" checked={overdueOnly} onChange={(e) => setParam({ overdue: e.target.checked ? 'true' : '' })} />
            Хугацаа хэтэрсэн
          </label>
        </div>

        {totals && (
          <dl className="grid grid-cols-2 gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm sm:grid-cols-4">
            {(
              [
                [rec ? '▲ Нэмэгдсэн (авлага үүссэн)' : '▲ Нэмэгдсэн (өглөг үүссэн)', totals.increase, totals.increaseRemaining, ''],
                [rec ? '▼ Бууруулсан (төлбөр, урьдчилгаа)' : '▼ Бууруулсан (төлсөн, урьдчилгаа)', totals.decrease, totals.decreaseRemaining, ''],
                ['Цэвэр үлдэгдэл', totals.outstanding, null, 'font-semibold'],
                ['Хугацаа хэтэрсэн', totals.overdue, null, Number(totals.overdue) > 0 ? 'text-red-700 font-semibold' : ''],
              ] as [string, string, string | null, string][]
            ).map(([label, v, rest, cls]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className={cn('text-base', cls)}>
                  <Amount value={v} />
                  {rest !== null && (
                    <span className="ml-1 text-xs text-slate-500">
                      (үлдэгдэл <Amount value={rest} />)
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title="Тооцооны мөр олдсонгүй">Шүүлтүүрээ өөрчилж үзнэ үү.</EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead className="text-xs font-medium text-slate-600">
                <tr className="border-b border-slate-300 bg-slate-50">
                  <th className="px-2 py-2 text-left">Огноо</th>
                  <th className="px-2 py-2 text-left">Бичилт</th>
                  <th className="px-2 py-2 text-left">Баримт</th>
                  <th className="px-2 py-2 text-left">Харилцагч</th>
                  <th className="px-2 py-2 text-left">Данс</th>
                  <th className="px-2 py-2 text-left">Гүйлгээний утга</th>
                  <th className="px-2 py-2 text-left">Төлөх хугацаа</th>
                  <th className="px-2 py-2 text-right">Дүн</th>
                  <th className="px-2 py-2 text-right">Хаагдсан</th>
                  <th className="px-2 py-2 text-right">Үлдэгдэл</th>
                  <th className="px-2 py-2 text-left">Төлөв</th>
                  <th className="w-28 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((i) => {
                  const inc = isIncreaseItem(i);
                  const doc = documentLink(i);
                  return (
                    <tr key={i.lineId} className={cn('border-b border-slate-100 hover:bg-slate-50', !inc && 'bg-emerald-50/40')}>
                      <td className="px-2 py-1.5 whitespace-nowrap">{formatDate(i.date)}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">
                        <Link to={`/journal/${i.entryId}`} className="text-blue-700 hover:underline">
                          {i.entryNumber}
                        </Link>
                      </td>
                      <td className="px-2 py-1.5 text-xs">
                        {doc.to ? (
                          <Link to={doc.to} className="text-blue-700 hover:underline">
                            {doc.label}
                          </Link>
                        ) : (
                          <span className="text-slate-500">{doc.label}</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Link to={`${side === 'receivable' ? '/arap/receivables' : '/arap/payables'}?partnerId=${i.partnerId}`} className="hover:text-blue-700 hover:underline">
                          {i.partnerName}
                        </Link>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-xs">{i.accountCode}</td>
                      <td className="max-w-52 truncate px-2 py-1.5 text-slate-600" title={i.description ?? ''}>
                        {i.description}
                      </td>
                      <td className={cn('px-2 py-1.5 whitespace-nowrap', i.overdue && 'text-red-700')}>
                        {formatDate(i.dueDate)}
                        {i.overdue && <span className="ml-1 text-xs">({i.daysOverdue} хоног)</span>}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <span className={cn('mr-1 text-xs', inc ? 'text-blue-700' : 'text-emerald-700')} aria-hidden>
                          {inc ? '▲' : '▼'}
                        </span>
                        <span className="sr-only">{inc ? 'Өсөлт' : 'Бууралт'}</span>
                        <Amount value={i.amount} />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <Amount value={i.settled} blankZero />
                      </td>
                      <td className="px-2 py-1.5 text-right font-medium">
                        <Amount value={i.remaining} />
                      </td>
                      <td className="px-2 py-1.5">
                        <StatusBadge item={i} />
                      </td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => setDetailId(i.lineId)}>
                          Дэлгэрэнгүй
                        </Button>
                        {canEdit && i.status === 'open' && (
                          <Button size="sm" onClick={() => setSettleItem(i)}>
                            Тооцоо хийх
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="print:hidden"><Pagination
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            unitFrom="мөрөөс"
            onPage={(p) => setParam({ page: p > 1 ? String(p) : '' })}
            onPageSize={(s) => setParam({ pageSize: String(s) })}
          /></div>
        )}
      </Card>

      <SettleDialog item={settleItem} onClose={() => setSettleItem(null)} />
      <DetailDialog lineId={detailId} canEdit={canEdit} onClose={() => setDetailId(null)} />
      <ConfirmDialog
        open={autoOpen}
        title="Автоматаар тулгах"
        confirmLabel="Тулгах"
        loading={auto.isPending}
        error={auto.error}
        onConfirm={() => void runAuto()}
        onClose={() => setAutoOpen(false)}
      >
        Сонгосон харилцагчийн нээлттэй мөрүүдийг хамгийн хуучнаас нь эхлэн (FIFO) дебит ↔ кредитээр тулгана.
      </ConfirmDialog>
    </div>
  );
}

function DetailDialog({ lineId, canEdit, onClose }: { lineId: string | null; canEdit: boolean; onClose: () => void }) {
  const q = useOpenItem(lineId);
  const del = useDeleteSettlement();
  const toast = useToast();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const d = q.data;
  const doc = d ? documentLink(d) : null;

  return (
    <Modal open={!!lineId} onClose={onClose} title="Тооцооны мөр" size="lg">
      {q.isLoading ? (
        <PageLoader />
      ) : q.error ? (
        <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
      ) : d ? (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-3 rounded-md bg-slate-50 px-3 py-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Харилцагч</dt>
              <dd className="font-medium">{d.partnerName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Бичилт / баримт</dt>
              <dd>
                <Link to={`/journal/${d.entryId}`} className="font-mono text-xs text-blue-700 hover:underline">
                  {d.entryNumber}
                </Link>
                {doc && (
                  <>
                    {' · '}
                    {doc.to ? (
                      <Link to={doc.to} className="text-blue-700 hover:underline">
                        {doc.label}
                      </Link>
                    ) : (
                      doc.label
                    )}
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Төлөв</dt>
              <dd>
                <StatusBadge item={d} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Дүн</dt>
              <dd>
                <Amount value={d.amount} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Хаагдсан</dt>
              <dd>
                <Amount value={d.settled} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Үлдэгдэл</dt>
              <dd className="font-semibold">
                <Amount value={d.remaining} />
              </dd>
            </div>
          </dl>
          {d.settlements.length === 0 ? (
            <p className="text-sm text-slate-500">Тулгалт хийгдээгүй</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-xs font-medium text-slate-600">
                <tr className="border-b border-slate-300 bg-slate-50">
                  <th className="px-2 py-2 text-left">Огноо</th>
                  <th className="px-2 py-2 text-left">Эсрэг мөр</th>
                  <th className="px-2 py-2 text-left">Төрөл</th>
                  <th className="px-2 py-2 text-right">Дүн</th>
                  <th className="w-20 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {d.settlements.map((s) => (
                  <tr key={s.id} className="border-b border-slate-100">
                    <td className="px-2 py-1.5 whitespace-nowrap">{formatDate(s.date)}</td>
                    <td className="px-2 py-1.5">
                      <span className="font-mono text-xs">{s.counterpart.entryNumber}</span>{' '}
                      <span className="text-slate-500">{s.counterpart.description}</span>
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge tone={s.kind === 'reversal' ? 'gray' : 'blue'}>{SettlementKindLabel[s.kind]}</Badge>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Amount value={s.amount} />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {canEdit && s.kind !== 'reversal' && (
                        <Button size="sm" variant="ghost" onClick={() => setConfirmId(s.id)}>
                          Цуцлах
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : null}
      <ConfirmDialog
        open={!!confirmId}
        title="Тулгалт цуцлах"
        tone="danger"
        confirmLabel="Цуцлах"
        loading={del.isPending}
        error={del.error}
        onClose={() => setConfirmId(null)}
        onConfirm={() =>
          confirmId &&
          del.mutate(confirmId, {
            onSuccess: () => {
              toast.success('Тулгалт цуцлагдлаа');
              setConfirmId(null);
            },
          })
        }
      >
        Тулгалтыг цуцалбал хоёр мөр дахин нээгдэнэ.
      </ConfirmDialog>
    </Modal>
  );
}
