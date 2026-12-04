import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Folder, FolderOpen, Pencil, Plus, Search } from 'lucide-react';
import { AccountType, AccountTypeLabel, PartnerLedgerLabel, type Account } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useUpdateAccount } from '@/api/hooks';
import { buildAccountTree, flattenTree, searchWithAncestors } from '@/lib/account-tree';
import { cn } from '@/lib/cn';
import { Badge, Button, Card, EmptyState, ErrorAlert, Input, PageHeader, PageLoader, Select, Switch } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { errorMessage } from '@/api/errors';
import { AccountDialog, type AccountDialogState } from './AccountDialog';

export function AccountsPage() {
  const { data: accounts, isLoading, error, refetch } = useAccounts();
  const { company } = useCurrentCompany();
  const update = useUpdateAccount();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<AccountType | ''>('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<AccountDialogState>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const canEdit = company?.role === 'owner' || company?.role === 'chief_accountant';
  const noEditReason = 'Дансны төлөвлөгөө засах эрх зөвхөн эзэмшигч, ерөнхий нягтланд байна';

  const all = useMemo(() => accounts ?? [], [accounts]);
  const scoped = useMemo(() => (typeFilter ? all.filter((a) => a.type === typeFilter) : all), [all, typeFilter]);
  const tree = useMemo(() => buildAccountTree(scoped), [scoped]);
  const searching = query.trim().length > 0;
  const visibleIds = useMemo(() => (searching ? searchWithAncestors(scoped, query) : null), [scoped, query, searching]);
  const rows = useMemo(
    () =>
      flattenTree(
        tree,
        (id) => searching || !collapsed.has(id),
        (id) => !visibleIds || visibleIds.has(id),
      ),
    [tree, collapsed, searching, visibleIds],
  );

  const groupIds = useMemo(() => all.filter((a) => a.isGroup).map((a) => a.id), [all]);
  const stats = useMemo(
    () => ({ total: all.length, leaf: all.filter((a) => !a.isGroup).length, inactive: all.filter((a) => !a.isActive).length }),
    [all],
  );

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const setActive = async (a: Account, isActive: boolean) => {
    setTogglingId(a.id);
    try {
      await update.mutateAsync({ id: a.id, input: { isActive } });
      toast.success(`${a.code} ${isActive ? 'идэвхжлээ' : 'идэвхгүй боллоо'}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Дансны төлөвлөгөө"
        subtitle={accounts ? `Нийт ${stats.total} данс · ${stats.leaf} дэд данс · ${stats.inactive} идэвхгүй` : undefined}
        actions={
          <Button
            variant="primary"
            icon={<Plus className="size-4" />}
            onClick={() => setDialog({ mode: 'create' })}
            disabled={!canEdit}
            title={canEdit ? undefined : noEditReason}
          >
            Данс нэмэх
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          <div className="relative w-72">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Код эсвэл нэрээр хайх…"
              className="pl-8"
              aria-label="Данс хайх"
            />
          </div>
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as AccountType | '')} className="w-40" aria-label="Төрөл">
            <option value="">Бүх төрөл</option>
            {AccountType.options.map((t) => (
              <option key={t} value={t}>
                {AccountTypeLabel[t]}
              </option>
            ))}
          </Select>
          <div className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setCollapsed(new Set())} disabled={searching}>
              Бүгдийг дэлгэх
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCollapsed(new Set(groupIds))} disabled={searching}>
              Бүгдийг хураах
            </Button>
          </div>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={searching ? 'Хайлтад тохирох данс олдсонгүй' : 'Данс бүртгэгдээгүй байна'} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="px-3 py-2">Код / Дансны нэр</th>
                  <th className="w-28 px-3 py-2">Төрөл</th>
                  <th className="w-24 px-3 py-2">Үлдэгдэл</th>
                  <th className="w-24 px-3 py-2">Ангилал</th>
                  <th className="w-20 px-3 py-2 text-center">Идэвхтэй</th>
                  <th className="w-40 px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((a) => {
                  const hasChildren = a.children.length > 0;
                  const isOpen = searching || !collapsed.has(a.id);
                  const matched = searching && visibleIds?.has(a.id) && a.code.toLowerCase().startsWith(query.trim().toLowerCase());
                  return (
                    <tr key={a.id} className={cn('group hover:bg-slate-50', a.isGroup && 'bg-slate-50/60', !a.isActive && 'text-slate-400')}>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-1.5" style={{ paddingLeft: a.level * 20 }}>
                          {hasChildren ? (
                            <button
                              type="button"
                              onClick={() => toggle(a.id)}
                              className="rounded p-0.5 text-slate-500 hover:bg-slate-200"
                              aria-label={isOpen ? 'Хураах' : 'Дэлгэх'}
                              aria-expanded={isOpen}
                            >
                              {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                            </button>
                          ) : (
                            <span className="inline-block w-4.5" />
                          )}
                          {a.isGroup ? (
                            isOpen && hasChildren ? (
                              <FolderOpen className="size-4 shrink-0 text-amber-500" />
                            ) : (
                              <Folder className="size-4 shrink-0 text-amber-500" />
                            )
                          ) : null}
                          <span className={cn('font-mono text-xs', a.isGroup ? 'font-semibold text-slate-700' : 'text-slate-500', matched && 'bg-yellow-100')}>
                            {a.code}
                          </span>
                          <span className={cn(a.isGroup && 'font-semibold text-slate-900', !a.isActive && 'line-through')}>{a.name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-slate-600">{AccountTypeLabel[a.type]}</td>
                      <td className="px-3 py-1.5 text-slate-600">{a.normalBalance === 'debit' ? 'Дебит' : 'Кредит'}</td>
                      <td className="px-3 py-1.5">
                        {a.isGroup ? <Badge tone="amber">Бүлэг</Badge> : <Badge tone="gray">Дэд данс</Badge>}
                        {a.partnerLedger && (
                          <Badge tone={a.partnerLedger === 'receivable' ? 'blue' : 'green'} className="ml-1">
                            {PartnerLedgerLabel[a.partnerLedger]}
                          </Badge>
                        )}
                        {a.currency && (
                          <Badge tone="amber" className="ml-1">
                            {a.currency}
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-center">
                        <Switch
                          checked={a.isActive}
                          disabled={!canEdit || togglingId === a.id}
                          label={a.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}
                          onChange={(v) => void setActive(a, v)}
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap">
                        <div className="invisible flex justify-end gap-1 group-hover:visible group-focus-within:visible">
                          {a.isGroup && (
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<Plus className="size-3.5" />}
                              disabled={!canEdit}
                              title={canEdit ? 'Энэ бүлэгт дэд данс нэмэх' : noEditReason}
                              onClick={() => setDialog({ mode: 'create', parent: a })}
                            >
                              Дэд данс
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Pencil className="size-3.5" />}
                            disabled={!canEdit}
                            title={canEdit ? 'Засах' : noEditReason}
                            onClick={() => setDialog({ mode: 'edit', account: a })}
                          >
                            Засах
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AccountDialog state={dialog} accounts={all} onClose={() => setDialog(null)} />
    </div>
  );
}
