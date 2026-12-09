import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CheckCheck, Landmark, RotateCcw, Search as SearchIcon, X } from 'lucide-react';
import {
  BankStatementLineStatus,
  BankStatementLineStatusLabel,
  formatMoney,
  type BankStatementLine,
  type BankStatementSuggestion,
  type BulkPostResult,
} from '@sanhuu/shared';
import { useBankLineAction, useBankStatementLines, useCashBankAccounts, useCurrentCompany, usePostSuggestedBankLines } from '@/api/hooks';
import type { BankLineListQuery } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { DateRangeFields } from '@/components/ledger';
import { Pagination } from '@/components/Pagination';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, InfoAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate } from '@/lib/dates';
import { PAGE_SIZES } from '@/lib/pagination';
import { NO_TREASURY_WRITE, canWriteTreasury } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { BankImportWizard } from './BankImportWizard';
import { BankPostDialog } from './BankPostDialog';

const CONF_TONE = { high: 'green', medium: 'amber', none: 'gray' } as const;
const CONF_LABEL = { high: 'Өндөр', medium: 'Дунд', none: 'Байхгүй' } as const;

export function BankStatementsPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const canEdit = canWriteTreasury(company?.role);
  const toast = useToast();
  const accountsQ = useCashBankAccounts();
  const bankAccounts = useMemo(() => (accountsQ.data ?? []).filter((a) => a.kind === 'bank' && a.isActive && !a.currency), [accountsQ.data]);

  const accountId = params.get('accountId') || bankAccounts[0]?.id || '';
  const account = bankAccounts.find((a) => a.id === accountId);
  const statusParam = params.get('status');
  const status = statusParam === null ? 'new' : BankStatementLineStatus.safeParse(statusParam).success ? (statusParam as BankStatementLineStatus) : '';
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : '';
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : '';
  const [searchText, setSearchText] = useState(params.get('q') ?? '');
  const search = useDebouncedValue(searchText.trim(), 300);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(pageSizeParam) ? pageSizeParam : 50;

  const update = (patch: Record<string, string | number | undefined>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) next.delete(k);
      else next.set(k, String(v));
    }
    if (resetPage && !('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const query = useMemo<BankLineListQuery | null>(
    () => (accountId ? { cashBankAccountId: accountId, status: status || undefined, from: from || undefined, to: to || undefined, search: search || undefined, page, pageSize } : null),
    [accountId, status, from, to, search, page, pageSize],
  );
  const { data, isLoading, error, refetch, isFetching } = useBankStatementLines(query);
  const items = data?.items ?? [];

  const [postLine, setPostLine] = useState<BankStatementLine | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkResult, setBulkResult] = useState<BulkPostResult | null>(null);
  const action = useBankLineAction();
  const bulk = usePostSuggestedBankLines();
  const [busyId, setBusyId] = useState<string | null>(null);

  const newLines = items.filter((l) => l.status === 'new');
  const highIds = newLines.filter((l) => l.suggestion?.confidence === 'high').map((l) => l.id);
  const bulkIds = selected.size > 0 ? [...selected].filter((id) => newLines.some((l) => l.id === id)) : highIds;

  const runAction = async (l: BankStatementLine, a: 'ignore' | 'restore') => {
    setBusyId(l.id);
    try {
      await action.mutateAsync({ id: l.id, action: a });
      toast.success(a === 'ignore' ? 'Алгаслаа' : 'Сэргээлээ');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const runBulk = async () => {
    setBulkResult(null);
    try {
      const r = await bulk.mutateAsync(bulkIds);
      setBulkResult(r);
      setSelected(new Set());
      toast.success(`${r.posted} гүйлгээ бүртгэгдлээ`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Банкны хуулга"
        subtitle="Хуулга импортлож, гүйлгээг мөнгөн баримт болгон тулгана"
        actions={
          <Button
            variant="primary"
            icon={<CheckCheck className="size-4" />}
            disabled={!canEdit || bulkIds.length === 0}
            loading={bulk.isPending}
            title={canEdit ? undefined : NO_TREASURY_WRITE}
            onClick={() => void runBulk()}
          >
            Санал болгосныг бүртгэх ({bulkIds.length})
          </Button>
        }
      />

      {accountsQ.isLoading ? (
        <PageLoader />
      ) : bankAccounts.length === 0 ? (
        <Card>
          <EmptyState title="Төгрөгийн харилцах данс байхгүй" icon={<Landmark className="size-8" />}>
            <Link to="/treasury/accounts" className="text-sm text-blue-600 hover:underline">
              Касс, харилцах данс нэмэх
            </Link>
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="mb-3 flex items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">Харилцах данс</span>
              <Select
                value={accountId}
                onChange={(e) => {
                  setSelected(new Set());
                  update({ accountId: e.target.value });
                }}
                className="w-72"
              >
                {bankAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.bankAccountNumber ? ` · ${a.bankAccountNumber}` : ''}
                  </option>
                ))}
              </Select>
            </label>
          </div>

          {account && canEdit && <BankImportWizard account={account} />}

          {bulkResult && (
            <InfoAlert className="mb-3" tone={bulkResult.skipped.length > 0 ? 'amber' : 'blue'}>
              <div>
                Бүртгэгдсэн: <b>{bulkResult.posted}</b>, алгассан: <b>{bulkResult.skipped.length}</b>
              </div>
              {bulkResult.skipped.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
                  {bulkResult.skipped.slice(0, 10).map((s) => {
                    const l = items.find((x) => x.id === s.id);
                    return (
                      <li key={s.id}>
                        {l ? `${formatDate(l.date)} ${formatMoney(l.amount)} — ` : ''}
                        {s.reason}
                      </li>
                    );
                  })}
                  {bulkResult.skipped.length > 10 && <li>… өөр {bulkResult.skipped.length - 10}</li>}
                </ul>
              )}
            </InfoAlert>
          )}

          <Card>
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-700">Төлөв</span>
                <Select value={status} onChange={(e) => update({ status: e.target.value })} className="w-40">
                  <option value="">Бүгд</option>
                  {BankStatementLineStatus.options.map((s) => (
                    <option key={s} value={s}>
                      {BankStatementLineStatusLabel[s]}
                    </option>
                  ))}
                </Select>
              </label>
              <DateRangeFields value={{ from, to }} onChange={(v) => update({ from: v.from || undefined, to: v.to || undefined })} allowEmpty />
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-700">Хайх</span>
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-slate-400" />
                  <Input
                    className="w-56 pl-8"
                    placeholder="Утга, нэр, данс…"
                    value={searchText}
                    onChange={(e) => {
                      setSearchText(e.target.value);
                      update({ page: 1 }, false);
                    }}
                  />
                </div>
              </label>
            </div>

            {isLoading ? (
              <PageLoader />
            ) : error ? (
              <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
            ) : items.length === 0 ? (
              <EmptyState title="Гүйлгээ олдсонгүй" icon={<Landmark className="size-8" />} />
            ) : (
              <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                      <th className="w-8 px-3 py-2">
                        <Checkbox
                          label=""
                          aria-label="Бүгдийг сонгох"
                          checked={newLines.length > 0 && newLines.every((l) => selected.has(l.id))}
                          disabled={newLines.length === 0}
                          onChange={(e) => setSelected(e.target.checked ? new Set(newLines.map((l) => l.id)) : new Set())}
                        />
                      </th>
                      <th className="w-24 px-3 py-2">Огноо</th>
                      <th className="w-32 px-3 py-2 text-right">Дүн</th>
                      <th className="px-3 py-2">Гүйлгээний утга</th>
                      <th className="w-44 px-3 py-2">Харьцсан</th>
                      <th className="w-72 px-3 py-2">Санал</th>
                      <th className="w-36 px-3 py-2">Төлөв</th>
                      <th className="w-44 px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((l) => (
                      <tr key={l.id} className={cn('align-top hover:bg-slate-50', l.status === 'ignored' && 'text-slate-400')}>
                        <td className="px-3 py-2">
                          {l.status === 'new' && <Checkbox label="" aria-label="Сонгох" checked={selected.has(l.id)} onChange={(e) => toggle(l.id, e.target.checked)} />}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(l.date)}</td>
                        <td className={cn('px-3 py-2 text-right font-medium tabular-nums whitespace-nowrap', Number(l.amount) < 0 ? 'text-red-600' : 'text-green-700')}>
                          {Number(l.amount) > 0 ? '+' : ''}
                          {formatMoney(l.amount)}
                        </td>
                        <td className="px-3 py-2">
                          <div className="line-clamp-2" title={l.description}>
                            {l.description}
                          </div>
                          {l.reference && <div className="text-xs text-slate-400">Лавлагаа: {l.reference}</div>}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <div>{l.counterpartyName}</div>
                          <div className="font-mono text-slate-400">{l.counterpartyAccount}</div>
                        </td>
                        <td className="px-3 py-2 text-xs">{l.status === 'new' && l.suggestion && <SuggestionCell s={l.suggestion} />}</td>
                        <td className="px-3 py-2 text-xs">
                          <Badge tone={l.status === 'posted' ? 'green' : l.status === 'ignored' ? 'gray' : 'blue'}>{BankStatementLineStatusLabel[l.status]}</Badge>
                          {l.cashDocument && (
                            <div className="mt-1">
                              <Link to={`/treasury/documents/${l.cashDocument.id}`} className="font-mono text-blue-600 hover:underline">
                                {l.cashDocument.number ?? 'Баримт'}
                              </Link>
                              {l.cashDocument.status === 'cancelled' && <span className="text-red-600"> (цуцлагдсан)</span>}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex justify-end gap-1">
                            {l.status === 'new' && (
                              <>
                                <Button size="sm" variant="primary" disabled={!canEdit} title={canEdit ? undefined : NO_TREASURY_WRITE} onClick={() => setPostLine(l)}>
                                  Бүртгэх
                                </Button>
                                <Button size="sm" icon={<X className="size-3.5" />} disabled={!canEdit} loading={busyId === l.id} onClick={() => void runAction(l, 'ignore')}>
                                  Алгасах
                                </Button>
                              </>
                            )}
                            {(l.status === 'ignored' || (l.status === 'posted' && l.cashDocument?.status === 'cancelled')) && (
                              <Button size="sm" icon={<RotateCcw className="size-3.5" />} disabled={!canEdit} loading={busyId === l.id} onClick={() => void runAction(l, 'restore')}>
                                Сэргээх
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data && (
              <Pagination
                total={data.total}
                page={data.page}
                pageSize={data.pageSize}
                unitFrom="гүйлгээнээс"
                onPage={(p) => update({ page: p }, false)}
                onPageSize={(s) => update({ pageSize: s })}
              />
            )}
          </Card>
        </>
      )}

      <BankPostDialog line={postLine} onClose={() => setPostLine(null)} />
    </div>
  );
}

function SuggestionCell({ s }: { s: BankStatementSuggestion }) {
  if (s.confidence === 'none') return <span className="text-slate-400">—</span>;
  return (
    <div className="space-y-0.5">
      <Badge tone={CONF_TONE[s.confidence]}>{CONF_LABEL[s.confidence]}</Badge>
      {s.partner && <div className="font-medium text-slate-800">{s.partner.name}</div>}
      {s.counterAccount && (
        <div>
          <span className="font-mono">{s.counterAccount.code}</span> {s.counterAccount.name}
        </div>
      )}
      {s.openItem && (
        <div className="text-slate-600">
          Нээлттэй мөр: {s.openItem.documentNumber ?? s.openItem.entryNumber ?? formatDate(s.openItem.date)} · {formatMoney(s.openItem.remaining)}
        </div>
      )}
      <div className="text-slate-400">{s.reason}</div>
    </div>
  );
}
