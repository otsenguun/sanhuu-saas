import { ExportButtons } from '@/components/ExportButtons';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BookOpen, RotateCcw } from 'lucide-react';
import type { JournalEntry } from '@sanhuu/shared';
import { cashAccountLabel } from '@/lib/cash-document-form';
import { useCashBankAccounts, useCashBook, useCurrentCompany, useJournalEntriesById, useReverseTransfer } from '@/api/hooks';
import { Amount, DateRangeFields } from '@/components/ledger';
import { Badge, Button, Card, EmptyState, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, startOfMonth, today } from '@/lib/dates';
import { canWriteTreasury } from '@/lib/permissions';

/** Дотоод шилжүүлгийг буцаах (сторно) — огноо асууна */
function ReverseTransferDialog({ entry, onClose }: { entry: JournalEntry; onClose: () => void }) {
  const reverse = useReverseTransfer();
  const toast = useToast();
  const [date, setDate] = useState(today() >= entry.date ? today() : entry.date);
  const [description, setDescription] = useState('');
  const dateError = !isValidIsoDate(date) ? 'Огноо буруу байна' : date < entry.date ? 'Шилжүүлгийн огнооноос өмнө байж болохгүй' : null;

  const submit = async () => {
    if (dateError) return;
    try {
      const rev = await reverse.mutateAsync({
        entryId: entry.id,
        input: { date, ...(description.trim() ? { description: description.trim() } : {}) },
      });
      toast.success(`Шилжүүлэг буцаагдлаа. Сторно бичилт: ${rev.number ?? ''}`);
      onClose();
    } catch {
      /* reverse.error */
    }
  };

  return (
    <Modal
      open
      title="Шилжүүлэг буцаах"
      onClose={reverse.isPending ? () => {} : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={reverse.isPending}>
            Болих
          </Button>
          <Button variant="danger" icon={<RotateCcw className="size-4" />} loading={reverse.isPending} disabled={!!dateError} onClick={() => void submit()}>
            Буцаах
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-sm text-slate-600">
          <b className="font-mono">{entry.number}</b> — {entry.description}. Дебит, кредитийг сольсон сторно бичилт үүснэ.
        </p>
        <Field label="Буцаах огноо" htmlFor="rt-date" required error={dateError ?? undefined}>
          <Input id="rt-date" type="date" value={date} min={entry.date} invalid={!!dateError} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </Field>
        <Field label="Тайлбар" htmlFor="rt-desc" hint="Хоосон орхивол автоматаар үүснэ">
          <Input id="rt-desc" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <ErrorAlert error={reverse.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Кассын / харилцахын дэвтэр: эхний үлдэгдэл, гүйлгээ бүрийн дараах үлдэгдэл, эцсийн үлдэгдэл */
export function CashBookPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const { data: cashAccounts, isLoading: accountsLoading } = useCashBankAccounts();

  const accountParam = params.get('accountId') ?? '';
  const accountId = cashAccounts?.some((a) => a.id === accountParam) ? accountParam : (cashAccounts?.[0]?.id ?? '');
  const from = isValidIsoDate(params.get('from')) ? params.get('from')! : startOfMonth();
  const to = isValidIsoDate(params.get('to')) ? params.get('to')! : today();
  const rangeError = from > to ? 'Эхлэх огноо дуусах огнооноос хойш байна' : null;
  const query = useMemo(() => (accountId && !rangeError ? { cashBankAccountId: accountId, from, to } : null), [accountId, from, to, rangeError]);
  const { data, isLoading, error, refetch, isFetching } = useCashBook(query);
  const canEdit = canWriteTreasury(company?.role);
  const [reversing, setReversing] = useState<JournalEntry | null>(null);

  // CashBookLine-д source байхгүй тул баримтгүй мөрүүдийн бичилтийг татаж шилжүүлэг (source=treasury) эсэхийг ялгана
  const looseEntryIds = useMemo(() => [...new Set((data?.lines ?? []).filter((l) => !l.documentId).map((l) => l.entryId))], [data]);
  const entryQueries = useJournalEntriesById(looseEntryIds);
  const entryById = new Map<string, JournalEntry>();
  for (const q of entryQueries) if (q.data) entryById.set(q.data.id, q.data);

  const transferAction = (entryId: string) => {
    const e = entryById.get(entryId);
    if (!e || e.source !== 'treasury' || e.reversalOfId) return null;
    if (e.status === 'reversed') return <Badge tone="red">Буцаагдсан</Badge>;
    if (!canEdit) return null;
    return (
      <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setReversing(e)} title="Шилжүүлгийг буцаах">
        Буцаах
      </Button>
    );
  };

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const account = data?.account;
  const title = account?.kind === 'bank' ? 'ХАРИЛЦАХЫН ДЭВТЭР' : 'КАССЫН ДЭВТЭР';

  return (
    <div className="max-w-7xl">
      <div className="print:hidden">
        <PageHeader
          title="Кассын дэвтэр"
          subtitle="Касс, харилцахын гүйлгээ ба үлдэгдэл (батлагдсан бичилтээр)"
          actions={
            <ExportButtons disabled={!data} getTable={() => ({
                title: account?.kind === 'bank' ? 'Харилцахын дэвтэр' : 'Кассын дэвтэр',
                period: `${account ? `${account.name}, ` : ''}${formatDate(data!.from)} – ${formatDate(data!.to)}`,
                fileSuffix: [data!.from, data!.to],
                columns: [
                  { header: 'Огноо', key: 'date', type: 'date' as const },
                  { header: 'Баримт', key: 'doc', width: 16 },
                  { header: 'Бичилт', key: 'num', width: 16 },
                  { header: 'Гүйлгээний утга', key: 'desc', width: 50 },
                  { header: 'Харилцагч', key: 'partner', width: 30 },
                  { header: 'Орлого', key: 'receipt', type: 'money' as const },
                  { header: 'Зарлага', key: 'payment', type: 'money' as const },
                  { header: 'Үлдэгдэл', key: 'balance', type: 'money' as const },
                ],
                rows: [
                  { values: { date: data!.from, desc: 'Эхний үлдэгдэл', balance: data!.openingBalance } },
                  ...data!.lines.map((l) => ({
                    values: {
                      date: l.date,
                      doc: l.documentNumber,
                      num: l.entryNumber,
                      desc: l.description,
                      partner: l.partnerName,
                      receipt: l.receipt,
                      payment: l.payment,
                      balance: l.balance,
                    },
                  })),
                ],
                totals: [
                  { desc: 'Нийт дүн', receipt: data!.totalReceipt, payment: data!.totalPayment },
                  { date: data!.to, desc: 'Эцсийн үлдэгдэл', balance: data!.closingBalance },
                ],
              })} />
          }
        />
      </div>

      {/* Хэвлэх үеийн гарчиг */}
      <div className="mb-3 hidden text-center print:block">
        <div className="text-sm">{company?.name}</div>
        <h1 className="text-lg font-bold">{title}</h1>
        <div className="text-sm">
          {account && (
            <>
              {account.name} ({account.accountCode}
              {account.bankAccountNumber ? `, ${account.bankName ?? ''} ${account.bankAccountNumber}` : ''}) ·{' '}
            </>
          )}
          {formatDate(from)} – {formatDate(to)}
        </div>
      </div>

      <Card className="print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Касс / харилцах</span>
            <Select value={accountId} onChange={(e) => setParam({ accountId: e.target.value })} className="w-64" disabled={!cashAccounts?.length}>
              {(cashAccounts ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {cashAccountLabel(a)}
                </option>
              ))}
            </Select>
          </label>
          <DateRangeFields value={{ from, to }} onChange={(r) => setParam({ from: r.from, to: r.to })} />
        </div>

        {accountsLoading ? (
          <PageLoader />
        ) : !cashAccounts?.length ? (
          <EmptyState title="Касс, харилцах данс бүртгэгдээгүй байна" icon={<BookOpen className="size-8" />}>
            <Link to="/treasury/accounts" className="text-blue-700 hover:underline">
              Касс, харилцах
            </Link>{' '}
            хэсгээс данс бүртгэнэ үү.
          </EmptyState>
        ) : rangeError ? (
          <ErrorAlert className="m-3" error={rangeError} />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : data ? (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm print:text-[10px]">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-xs font-medium text-slate-600">
                  <th className="w-24 px-3 py-2">Огноо</th>
                  <th className="w-36 px-3 py-2">Баримт / бичилт</th>
                  <th className="px-3 py-2">Гүйлгээний утга</th>
                  <th className="px-3 py-2">Харилцагч</th>
                  <th className="w-32 px-3 py-2 text-right">Орлого</th>
                  <th className="w-32 px-3 py-2 text-right">Зарлага</th>
                  <th className="w-36 px-3 py-2 text-right">Үлдэгдэл</th>
                  <th className="w-24 px-2 py-2 print:hidden" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-slate-50/70 font-medium">
                  <td className="px-3 py-1.5 tabular-nums">{formatDate(data.from)}</td>
                  <td colSpan={5} className="px-3 py-1.5 text-slate-600">
                    Эхний үлдэгдэл
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={data.openingBalance} />
                  </td>
                  <td className="print:hidden" />
                </tr>
                {data.lines.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                      Энэ хугацаанд гүйлгээ алга
                    </td>
                  </tr>
                )}
                {data.lines.map((l, i) => (
                  <tr key={`${l.entryId}-${i}`} className="hover:bg-slate-50">
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(l.date)}</td>
                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                      {l.documentId && l.documentNumber ? (
                        <Link to={`/treasury/documents/${l.documentId}`} className="text-blue-700 hover:underline">
                          {l.documentNumber}
                        </Link>
                      ) : null}
                      <Link
                        to={`/journal/${l.entryId}`}
                        className={cn('hover:underline', l.documentNumber ? 'block text-[11px] text-slate-400' : 'text-blue-700')}
                      >
                        {l.entryNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5">{l.description}</td>
                    <td className="px-3 py-1.5 text-slate-600">{l.partnerName}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={l.receipt} blankZero />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={l.payment} blankZero />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={l.balance} />
                    </td>
                    <td className="px-2 py-1 text-right print:hidden">{l.documentId ? null : transferAction(l.entryId)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                  <td colSpan={4} className="px-3 py-2 text-right text-xs text-slate-600">
                    Нийт гүйлгээ ({data.lines.length})
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={data.totalReceipt} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={data.totalPayment} />
                  </td>
                  <td />
                  <td className="print:hidden" />
                </tr>
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td className="px-3 py-2 tabular-nums">{formatDate(data.to)}</td>
                  <td colSpan={5} className="px-3 py-2">
                    Эцсийн үлдэгдэл
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={data.closingBalance} />
                  </td>
                  <td className="print:hidden" />
                </tr>
              </tfoot>
            </table>
            <div className="mt-10 hidden grid-cols-2 gap-10 px-3 text-sm print:grid">
              <div>Кассчин: ____________________</div>
              <div>Ерөнхий нягтлан бодогч: ____________________</div>
            </div>
          </div>
        ) : null}
      </Card>
      {reversing && <ReverseTransferDialog entry={reversing} onClose={() => setReversing(null)} />}
    </div>
  );
}
