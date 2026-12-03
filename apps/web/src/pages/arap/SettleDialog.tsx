import { useMemo, useState } from 'react';
import Decimal from 'decimal.js';
import { formatMoney, type OpenItem } from '@sanhuu/shared';
import { useCreateSettlement, useSettlementCandidates } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { Button, ErrorAlert, Input, InfoAlert, Modal, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDate } from '@/lib/dates';

/** Нэг нээлттэй мөрийг эсрэг чиглэлийн нэг буюу хэд хэдэн мөртэй тулгах цонх */
export function SettleDialog({ item, onClose }: { item: OpenItem | null; onClose: () => void }) {
  return (
    <Modal open={!!item} onClose={onClose} title="Тооцоо хийх" size="lg">
      {item && <SettleBody key={item.lineId} item={item} onClose={onClose} />}
    </Modal>
  );
}

const toDec = (v: string): Decimal => {
  try {
    return v.trim() === '' ? new Decimal(0) : new Decimal(v);
  } catch {
    return new Decimal(NaN);
  }
};

function SettleBody({ item, onClose }: { item: OpenItem; onClose: () => void }) {
  const toast = useToast();
  const cands = useSettlementCandidates(item.lineId);
  const create = useCreateSettlement();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const budget = new Decimal(item.remaining);

  const used = useMemo(() => Object.values(amounts).reduce((a, v) => a.plus(toDec(v).isNaN() ? 0 : toDec(v)), new Decimal(0)), [amounts]);
  const left = budget.minus(used);
  const invalid = Object.entries(amounts).some(([id, v]) => {
    const c = cands.data?.find((x) => x.lineId === id);
    const d = toDec(v);
    return !c || d.isNaN() || d.lte(0) || d.gt(c.remaining) || !/^\d+(\.\d{1,2})?$/.test(v.trim());
  });
  const selected = Object.keys(amounts).length;

  const toggle = (c: OpenItem, on: boolean) =>
    setAmounts((prev) => {
      const next = { ...prev };
      if (!on) {
        delete next[c.lineId];
        return next;
      }
      const spent = Object.values(prev).reduce((a, v) => a.plus(toDec(v).isNaN() ? 0 : toDec(v)), new Decimal(0));
      const fill = Decimal.max(0, Decimal.min(c.remaining, budget.minus(spent)));
      next[c.lineId] = fill.toFixed(2);
      return next;
    });

  const submit = async () => {
    setError(null);
    let done = 0;
    try {
      for (const [id, v] of Object.entries(amounts)) {
        const debit = item.direction === 'debit';
        await create.mutateAsync({
          debitLineId: debit ? item.lineId : id,
          creditLineId: debit ? id : item.lineId,
          amount: new Decimal(v).toFixed(2),
        });
        done++;
      }
      toast.success(`${done} тулгалт хийгдлээ`);
      onClose();
    } catch (e) {
      setError(e);
      if (done > 0) toast.success(`${done} тулгалт хийгдсэн`);
    }
  };

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 rounded-md bg-slate-50 px-3 py-2 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-slate-500">Харилцагч</dt>
          <dd className="font-medium">{item.partnerName}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Данс / огноо</dt>
          <dd>
            {item.accountCode} · {formatDate(item.date)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Үлдэгдэл</dt>
          <dd className="font-semibold">
            <Amount value={item.remaining} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Тулгах боломжтой үлдэгдэл</dt>
          <dd className={left.isNeg() ? 'font-semibold text-red-600' : 'font-semibold'}>{formatMoney(left)}</dd>
        </div>
      </dl>

      {cands.isLoading ? (
        <PageLoader />
      ) : cands.error ? (
        <ErrorAlert error={cands.error} onRetry={() => void cands.refetch()} />
      ) : !cands.data || cands.data.length === 0 ? (
        <InfoAlert>Тулгах {item.direction === 'debit' ? 'кредит' : 'дебит'} мөр олдсонгүй (ижил харилцагч, ижил данс).</InfoAlert>
      ) : (
        <div className="max-h-80 overflow-auto rounded-md border border-slate-200">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs font-medium text-slate-600">
              <tr className="border-b border-slate-200">
                <th className="w-8 px-2 py-2" />
                <th className="px-2 py-2 text-left">Огноо</th>
                <th className="px-2 py-2 text-left">Бичилт</th>
                <th className="px-2 py-2 text-left">Гүйлгээний утга</th>
                <th className="px-2 py-2 text-right">Үлдэгдэл</th>
                <th className="w-36 px-2 py-2 text-right">Тулгах дүн</th>
              </tr>
            </thead>
            <tbody>
              {cands.data.map((c) => {
                const on = c.lineId in amounts;
                return (
                  <tr key={c.lineId} className="border-b border-slate-100">
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={on}
                        aria-label={`${c.entryNumber ?? ''} сонгох`}
                        onChange={(e) => toggle(c, e.target.checked)}
                      />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{formatDate(c.date)}</td>
                    <td className="px-2 py-1.5 font-mono text-xs">{c.entryNumber}</td>
                    <td className="max-w-56 truncate px-2 py-1.5 text-slate-600" title={c.description ?? ''}>
                      {c.description}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Amount value={c.remaining} />
                    </td>
                    <td className="px-2 py-1.5">
                      {on && (
                        <Input
                          inputMode="decimal"
                          className="h-7 text-right"
                          aria-label="Тулгах дүн"
                          value={amounts[c.lineId]}
                          onChange={(e) => setAmounts((p) => ({ ...p, [c.lineId]: e.target.value }))}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {left.isNeg() && <p className="text-sm text-red-600">Нийт дүн мөрийн үлдэгдлээс ({formatMoney(budget)}) их байна</p>}
      <ErrorAlert error={error} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button onClick={onClose} disabled={create.isPending}>
          Болих
        </Button>
        <Button variant="primary" loading={create.isPending} disabled={selected === 0 || invalid || left.isNeg()} onClick={() => void submit()}>
          Тулгах{selected > 0 ? ` (${selected})` : ''}
        </Button>
      </div>
    </div>
  );
}
