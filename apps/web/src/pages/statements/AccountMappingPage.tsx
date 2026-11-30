import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Link2, Search } from 'lucide-react';
import {
  AccountTypeLabel,
  MappingOriginLabel,
  StatementKindShortLabel,
  type AccountMappingRow,
  type AccountType,
  type StatementLineDef,
  type StatementSection,
} from '@sanhuu/shared';
import { useAccountMapping, useCurrentCompany, useUpdateAccountMapping } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { Badge, Card, Checkbox, EmptyState, ErrorAlert, InfoAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { canManageStatements } from '@/lib/permissions';

/** Гэрээ: хөрөнгө→asset, өр→liability, өмч→equity, орлого/зардал→income */
function sectionAccepts(section: StatementSection | null, type: AccountType): boolean {
  if (section === 'asset') return type === 'asset';
  if (section === 'liability') return type === 'liability';
  if (section === 'equity') return type === 'equity';
  if (section === 'income') return type === 'revenue' || type === 'expense';
  return false;
}

const lineLabel = (l: Pick<StatementLineDef, 'ref' | 'name' | 'statement'>) => `${StatementKindShortLabel[l.statement]} ${l.ref} · ${l.name}`;

export function AccountMappingPage() {
  const [params, setParams] = useSearchParams();
  const { data, isLoading, error, refetch, isFetching } = useAccountMapping();
  const { company } = useCurrentCompany();
  const canEdit = canManageStatements(company?.role);
  const update = useUpdateAccountMapping();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const onlyUnmapped = params.get('unmapped') === '1';

  const lineByCode = useMemo(() => new Map((data?.lines ?? []).map((l) => [l.code, l])), [data]);
  const detailLines = useMemo(() => (data?.lines ?? []).filter((l) => l.kind === 'line'), [data]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.accounts ?? []).filter(
      (a) => (!q || a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)) && (!onlyUnmapped || (!a.lineCode && !a.isGroup)),
    );
  }, [data, search, onlyUnmapped]);
  const unmappedCount = (data?.accounts ?? []).filter((a) => !a.lineCode && !a.isGroup).length;

  const setOnlyUnmapped = (v: boolean) => {
    const next = new URLSearchParams(params);
    if (v) next.set('unmapped', '1');
    else next.delete('unmapped');
    setParams(next, { replace: true });
  };

  const change = async (row: AccountMappingRow, value: string) => {
    setSavingId(row.accountId);
    try {
      const saved = await update.mutateAsync({ accountId: row.accountId, input: { lineCode: value || null } });
      toast.success(
        saved.lineCode
          ? `${row.code}: «${saved.lineName ?? saved.lineCode}» мөрд холбогдлоо`
          : `${row.code}: тохиргоо арилж, ${saved.origin ? 'стандарт/эцэг дансны мөрийг өвлөнө' : 'мөрд холбогдоогүй боллоо'}`,
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Дансны тайлангийн мөр"
        subtitle="Данс бүр СБТ эсвэл ОДТ-ийн аль мөрд орохыг заана. Тохируулаагүй бол стандарт эсвэл эцэг дансныхаа мөрийг өвлөнө."
      />

      {!canEdit && <InfoAlert className="mb-3">Тайлангийн мөрийг зөвхөн эзэмшигч, ерөнхий нягтлан тохируулна. Танд харах эрх байна.</InfoAlert>}
      {unmappedCount > 0 && (
        <InfoAlert tone="amber" className="mb-3">
          Мөрд холбогдоогүй {unmappedCount} данс байна. Үлдэгдэлтэй бол санхүүгийн тайланд орохгүй (СБТ тэнцэхгүй болно).
        </InfoAlert>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-3">
          <div className="relative w-72">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-slate-400" aria-hidden />
            <Input className="pl-8" placeholder="Код эсвэл нэрээр хайх…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Checkbox label="Зөвхөн холбогдоогүй" checked={onlyUnmapped} onChange={(e) => setOnlyUnmapped(e.target.checked)} />
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={onlyUnmapped ? 'Холбогдоогүй данс алга' : 'Данс олдсонгүй'} icon={<Link2 className="size-8" />} />
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-24 px-3 py-2">Код</th>
                  <th className="px-3 py-2">Данс</th>
                  <th className="w-28 px-3 py-2">Төрөл</th>
                  <th className="px-3 py-2">Үйлчлэх мөр</th>
                  <th className="w-80 px-3 py-2">Дансанд тохируулах</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((a) => {
                  const effective = a.lineCode ? lineByCode.get(a.lineCode) : undefined;
                  const options = detailLines.filter((l) => sectionAccepts(l.section, a.type));
                  const ownMissing = a.ownLineCode && !options.some((l) => l.code === a.ownLineCode);
                  const unmapped = !a.lineCode && !a.isGroup;
                  return (
                    <tr key={a.accountId} className={cn('hover:bg-slate-50', a.isGroup && 'font-semibold', unmapped && 'bg-amber-50/60')}>
                      <td className="px-3 py-1.5 font-mono text-xs">{a.code}</td>
                      <td className="px-3 py-1.5">
                        {a.name}
                        {a.isGroup && <span className="ml-1.5 text-xs font-normal text-slate-400">(бүлэг)</span>}
                      </td>
                      <td className="px-3 py-1.5 text-slate-600">{AccountTypeLabel[a.type]}</td>
                      <td className="px-3 py-1.5">
                        {a.lineCode ? (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className={cn(!effective && 'text-red-700')}>
                              {effective ? lineLabel(effective) : `${a.lineCode} (тодорхойлолтод алга)`}
                            </span>
                            {a.origin && (
                              <Badge tone={a.origin === 'own' ? 'blue' : 'gray'}>{MappingOriginLabel[a.origin]}</Badge>
                            )}
                          </span>
                        ) : (
                          <Badge tone="amber">Холбогдоогүй</Badge>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <Select
                          aria-label={`${a.code} дансны тайлангийн мөр`}
                          className="h-8 text-xs"
                          value={a.ownLineCode ?? ''}
                          disabled={!canEdit || savingId === a.accountId}
                          onChange={(e) => void change(a, e.target.value)}
                        >
                          <option value="">— Өвлөх (стандарт / эцэг данс) —</option>
                          {ownMissing && <option value={a.ownLineCode!}>{a.ownLineCode} (тохирохгүй)</option>}
                          {(['financial_position', 'income'] as const).map((st) => {
                            const opts = options.filter((l) => l.statement === st);
                            if (!opts.length) return null;
                            return (
                              <optgroup key={st} label={StatementKindShortLabel[st]}>
                                {opts.map((l) => (
                                  <option key={l.code} value={l.code}>
                                    {l.ref} · {l.name}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                        </Select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
