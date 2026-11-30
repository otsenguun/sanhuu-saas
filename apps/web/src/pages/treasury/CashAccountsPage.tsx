import { useMemo, useState } from 'react';
import { ArrowLeftRight, BookOpen, Pencil, Plus, Receipt, TriangleExclamationPoint, Wallet } from 'lucide-react';
import Decimal from 'decimal.js';
import { sumMoney, type CashBankAccount } from '@sanhuu/shared';
import { useAccounts, useCashBankAccounts, useCurrentCompany, useSaveCashBankAccount } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { Amount } from '@/components/ledger';
import { CashKindBadge } from '@/components/treasury';
import { Button, Card, EmptyState, ErrorAlert, LinkButton, PageHeader, PageLoader, Switch } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { NO_TREASURY_WRITE, canWriteTreasury } from '@/lib/permissions';
import { CashAccountDialog, type CashAccountDialogState } from './CashAccountDialog';
import { TransferDialog } from './TransferDialog';

export function CashAccountsPage() {
  const { data: cashAccounts, isLoading, error, refetch, isFetching } = useCashBankAccounts();
  const accountsQ = useAccounts();
  const { company } = useCurrentCompany();
  const canEdit = canWriteTreasury(company?.role);
  const save = useSaveCashBankAccount();
  const toast = useToast();
  const [dialog, setDialog] = useState<CashAccountDialogState>(null);
  const [transferFrom, setTransferFrom] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const list = useMemo(() => cashAccounts ?? [], [cashAccounts]);
  const totals = useMemo(
    () => ({
      cash: sumMoney(list.filter((a) => a.kind === 'cash').map((a) => a.balance)),
      bank: sumMoney(list.filter((a) => a.kind === 'bank').map((a) => a.balance)),
      all: sumMoney(list.map((a) => a.balance)),
    }),
    [list],
  );
  const activeCount = list.filter((a) => a.isActive).length;

  const setActive = async (a: CashBankAccount, isActive: boolean) => {
    setTogglingId(a.id);
    try {
      await save.mutateAsync({ id: a.id, update: { isActive } });
      toast.success(`${a.name} ${isActive ? 'идэвхжлээ' : 'идэвхгүй боллоо'}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Касс, харилцах"
        subtitle="Мөнгөн хөрөнгийн данс бүр ерөнхий дэвтрийн нэг дансанд холбогдоно. Үлдэгдэл — өнөөдрийн байдлаар."
        actions={
          <>
            <Button
              icon={<ArrowLeftRight className="size-4" />}
              disabled={!canEdit || activeCount < 2}
              title={!canEdit ? NO_TREASURY_WRITE : activeCount < 2 ? 'Хамгийн багадаа 2 идэвхтэй данс хэрэгтэй' : undefined}
              onClick={() => setTransferFrom('')}
            >
              Шилжүүлэг
            </Button>
            <Button
              variant="primary"
              icon={<Plus className="size-4" />}
              disabled={!canEdit}
              title={canEdit ? undefined : NO_TREASURY_WRITE}
              onClick={() => setDialog({ mode: 'create' })}
            >
              Шинэ данс
            </Button>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {(
          [
            ['Кассын үлдэгдэл', totals.cash],
            ['Харилцахын үлдэгдэл', totals.bank],
            ['Нийт мөнгөн хөрөнгө', totals.all],
          ] as const
        ).map(([label, value]) => (
          <Card key={label} className="px-4 py-3">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="mt-1 text-lg font-semibold text-slate-900">
              <Amount value={value} />
            </div>
          </Card>
        ))}
      </div>

      <Card>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title="Касс, харилцах данс бүртгэгдээгүй байна" icon={<Wallet className="size-8" />}>
            «Шинэ данс» товчоор кассаа, банкны харилцах дансаа бүртгэнэ үү.
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="w-28 px-3 py-2">Төрөл</th>
                  <th className="px-3 py-2">Нэр</th>
                  <th className="px-3 py-2">ЕД-ийн данс</th>
                  <th className="px-3 py-2">Банк, дансны дугаар</th>
                  <th className="w-40 px-3 py-2 text-right">Үлдэгдэл</th>
                  <th className="w-20 px-3 py-2 text-center">Идэвхтэй</th>
                  <th className="w-64 px-3 py-2 text-right">Үйлдэл</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((a) => {
                  const negative = new Decimal(a.balance).isNeg();
                  return (
                  <tr
                    key={a.id}
                    className={cn(
                      'hover:bg-slate-50',
                      !a.isActive && 'text-slate-400',
                      negative && (a.kind === 'bank' ? 'bg-amber-50/70' : 'bg-red-50/60'),
                    )}
                  >
                    <td className="px-3 py-1.5">
                      <CashKindBadge kind={a.kind} />
                    </td>
                    <td className="px-3 py-1.5 font-medium">{a.name}</td>
                    <td className="px-3 py-1.5">
                      <span className="font-mono text-xs">{a.accountCode}</span> <span className="text-slate-600">{a.accountName}</span>
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">
                      {a.kind === 'bank' ? (
                        <>
                          {a.bankName}
                          {a.bankAccountNumber && <span className="ml-1.5 font-mono text-xs">{a.bankAccountNumber}</span>}
                        </>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right font-medium">
                      <span className="inline-flex items-center justify-end gap-1.5">
                        {negative && (
                          <span
                            role="img"
                            title={a.kind === 'bank' ? 'Харилцахын үлдэгдэл хасах (овердрафт)' : 'Кассын үлдэгдэл хасах'}
                            aria-label={a.kind === 'bank' ? 'Харилцахын үлдэгдэл хасах (овердрафт)' : 'Кассын үлдэгдэл хасах'}
                          >
                            <TriangleExclamationPoint
                              className={cn('size-4', a.kind === 'bank' ? 'text-amber-600' : 'text-red-600')}
                              aria-hidden
                            />
                          </span>
                        )}
                        <Amount value={a.balance} />
                      </span>
                      {negative && a.kind === 'bank' && <div className="text-[11px] font-normal text-amber-700">Овердрафт</div>}
                    </td>
                    <td className="px-3 py-1.5 text-center">
                      <Switch
                        checked={a.isActive}
                        disabled={!canEdit || togglingId === a.id}
                        onChange={(v) => void setActive(a, v)}
                        label={a.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <div className="flex justify-end gap-1">
                        <LinkButton
                          size="sm"
                          variant="ghost"
                          icon={<Receipt className="size-3.5" />}
                          to={`/treasury/documents?${new URLSearchParams({ accountId: a.id })}`}
                        >
                          Баримт
                        </LinkButton>
                        <LinkButton
                          size="sm"
                          variant="ghost"
                          icon={<BookOpen className="size-3.5" />}
                          to={`/treasury/cash-book?${new URLSearchParams({ accountId: a.id })}`}
                        >
                          Дэвтэр
                        </LinkButton>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Pencil className="size-3.5" />}
                          disabled={!canEdit}
                          onClick={() => setDialog({ mode: 'edit', account: a })}
                          aria-label={`${a.name} засах`}
                          title="Засах"
                        />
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

      <CashAccountDialog state={dialog} accounts={accountsQ.data ?? []} cashAccounts={list} onClose={() => setDialog(null)} />
      <TransferDialog
        open={transferFrom !== null}
        cashAccounts={list}
        defaultFromId={transferFrom || undefined}
        onClose={() => setTransferFrom(null)}
      />
    </div>
  );
}
