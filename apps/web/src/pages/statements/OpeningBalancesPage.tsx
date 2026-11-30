import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CircleCheck, CircleExclamationPoint, Coins, Plus, RotateCcw, Save, Trash } from 'lucide-react';
import Decimal from 'decimal.js';
import { formatMoney, type Account, type OpeningBalances } from '@sanhuu/shared';
import { useAccounts, useCurrentCompany, useOpeningBalances, useSaveOpeningBalances } from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { Amount } from '@/components/ledger';
import { MoneyInput } from '@/components/MoneyInput';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, InfoAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { cn } from '@/lib/cn';
import { formatDate, isValidIsoDate, toIsoDate } from '@/lib/dates';
import { parseMoneyInput } from '@/lib/money-input';
import {
  draftFromOpening,
  emptyOpeningLine,
  isBlankOpeningLine,
  toOpeningBalancesInput,
  validateOpeningDraft,
  type OpeningDraftLine,
} from '@/lib/opening-balance-form';
import { canManageStatements } from '@/lib/permissions';

const dayBefore = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return toIsoDate(new Date(y, m - 1, d - 1));
};

export function OpeningBalancesPage() {
  const q = useOpeningBalances();
  const accountsQ = useAccounts();
  if (q.isLoading || accountsQ.isLoading) return <PageLoader />;
  const err = q.error ?? accountsQ.error;
  if (err || !q.data) return <ErrorAlert error={err ?? 'Мэдээлэл олдсонгүй'} onRetry={() => void q.refetch()} />;
  return (
    // Хадгалах/цуцлахад бичилтийн id солигдож форм шинэчлэгдэнэ (бусад refetch засварыг арилгахгүй)
    <OpeningBalancesForm
      key={q.data.entry?.id ?? 'none'}
      data={q.data}
      accounts={accountsQ.data ?? []}
    />
  );
}

function OpeningBalancesForm({ data, accounts }: { data: OpeningBalances; accounts: Account[] }) {
  const { company } = useCurrentCompany();
  const toast = useToast();
  const save = useSaveOpeningBalances();
  const [lines, setLines] = useState<OpeningDraftLine[]>(() => draftFromOpening(data));
  const [date, setDate] = useState(data.entry?.date ?? data.defaultDate ?? '');
  const [confirm, setConfirm] = useState<'save' | 'clear' | null>(null);
  const [initial] = useState(() => JSON.stringify({ lines: draftFromOpening(data).map(({ key: _k, ...l }) => l), date }));

  const canRole = canManageStatements(company?.role);
  const readOnly = !canRole || !data.editable;
  const options = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const v = validateOpeningDraft(lines, accounts);
  const diff = new Decimal(v.difference);
  const dirty = JSON.stringify({ lines: lines.map(({ key: _k, ...l }) => l), date }) !== initial;
  const dateError = !isValidIsoDate(date) ? 'Огноо оруулна уу' : null;
  const canSubmit = !readOnly && v.canSave && !dateError && dirty;

  const update = (key: string, patch: Partial<OpeningDraftLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [emptyOpeningLine()]));

  const submit = async (clear: boolean) => {
    try {
      const res = await save.mutateAsync(clear ? { lines: [] } : toOpeningBalancesInput(date, lines));
      toast.success(
        clear ? 'Эхний үлдэгдэл цуцлагдлаа (сторно бичилт үүслээ)' : `Эхний үлдэгдэл хадгалагдлаа: бичилт ${res.entry?.number ?? ''}`,
      );
      setConfirm(null);
    } catch {
      /* ConfirmDialog дотор харуулна */
    }
  };

  const reset = () => {
    setLines(draftFromOpening(data));
    setDate(data.entry?.date ?? data.defaultDate ?? '');
    save.reset();
  };

  const cellCls =
    'h-8 w-full rounded border border-slate-300 px-2 text-right text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none disabled:bg-slate-100';

  return (
    <div className="max-w-6xl pb-6">
      <PageHeader
        title="Эхний үлдэгдэл"
        subtitle="Огнооны өмнөх өдрийн эцсийн үлдэгдэл. Журналд «Эхний үлдэгдэл» эх үүсвэртэй нэг батлагдсан бичилт болж хадгалагдана."
      />

      <div className="mb-4 space-y-2">
        {data.entry ? (
          <InfoAlert>
            Одоогийн эхний үлдэгдэл:{' '}
            <Link to={`/journal/${data.entry.id}`} className="font-mono font-medium underline hover:no-underline">
              {data.entry.number}
            </Link>{' '}
            ({formatDate(data.entry.date)}). Хадгалахад хуучин бичилт сторнодогдож, шинэ бичилт батлагдана.
          </InfoAlert>
        ) : (
          <InfoAlert>Эхний үлдэгдэл оруулаагүй байна.</InfoAlert>
        )}
        {!data.editable && (
          <InfoAlert tone="amber">
            {data.entry
              ? 'Эхний үлдэгдлийн бичилтийн тайлант үе хаагдсан тул өөрчлөх боломжгүй.'
              : 'Нээлттэй тайлант үе алга. «Тайлант үе» хэсгээс шинэ жил нээнэ үү.'}
          </InfoAlert>
        )}
        {data.editable && !canRole && (
          <InfoAlert tone="amber">Эхний үлдэгдлийг зөвхөн эзэмшигч, ерөнхий нягтлан оруулна. Танд харах эрх байна.</InfoAlert>
        )}
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-4">
          <Field
            label="Огноо"
            htmlFor="opening-date"
            required
            error={!readOnly ? (dateError ?? undefined) : undefined}
            hint={isValidIsoDate(date) ? `${formatDate(dayBefore(date))}-ний эцсийн үлдэгдэл` : undefined}
          >
            <Input
              id="opening-date"
              type="date"
              className="w-44"
              value={date}
              disabled={readOnly}
              invalid={!readOnly && !!dateError}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          {data.defaultDate && !data.entry && (
            <p className="pb-6 text-xs text-slate-500">Санал болгох огноо: хамгийн эхний нээлттэй үеийн эхний өдөр ({formatDate(data.defaultDate)})</p>
          )}
        </div>
      </Card>

      <Card className="mt-4">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col className="w-10" />
            <col />
            <col className="w-[24%]" />
            <col className="w-40" />
            <col className="w-40" />
            <col className="w-10" />
          </colgroup>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <th className="px-2 py-2 text-center">№</th>
              <th className="px-2 py-2">Данс</th>
              <th className="px-2 py-2">Харилцагч</th>
              <th className="px-2 py-2 text-right">Дебит</th>
              <th className="px-2 py-2 text-right">Кредит</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((line, row) => {
              const err = !isBlankOpeningLine(line) ? v.lineErrors[line.key] : undefined;
              return (
                <tr key={line.key} className={cn('align-top', err && 'bg-red-50/40')}>
                  <td className="px-2 py-1.5 text-center text-xs text-slate-400 tabular-nums">
                    <div className="leading-8">{row + 1}</div>
                  </td>
                  <td className="px-2 py-1.5">
                    <AccountPicker
                      options={options}
                      allAccounts={accounts}
                      value={line.accountId}
                      onChange={(accountId) => update(line.key, { accountId })}
                      invalid={!!err && !line.accountId}
                      disabled={readOnly}
                      className="h-8"
                    />
                    {err && <div className="mt-0.5 text-xs text-red-600">{err}</div>}
                  </td>
                  <td className="px-2 py-1.5">
                    <PartnerPicker
                      value={line.partnerId}
                      label={line.partnerName || null}
                      onChange={(p) => update(line.key, { partnerId: p?.id ?? '', partnerName: p?.name ?? '' })}
                      placeholder="Сонголттой"
                      disabled={readOnly}
                      className="h-8"
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <MoneyInput
                      aria-label={`${row + 1}-р мөрийн дебит`}
                      value={line.debit}
                      disabled={readOnly}
                      onValueChange={(debit) =>
                        update(line.key, { debit, ...(debit && !parseMoneyInput(debit).isZero() ? { credit: '' } : {}) })
                      }
                      className={cellCls}
                      placeholder="0.00"
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <MoneyInput
                      aria-label={`${row + 1}-р мөрийн кредит`}
                      value={line.credit}
                      disabled={readOnly}
                      onValueChange={(credit) =>
                        update(line.key, { credit, ...(credit && !parseMoneyInput(credit).isZero() ? { debit: '' } : {}) })
                      }
                      className={cellCls}
                      placeholder="0.00"
                    />
                  </td>
                  <td className="px-1 py-1.5 text-center">
                    {!readOnly && (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => remove(line.key)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Мөр устгах"
                        aria-label={`${row + 1}-р мөр устгах`}
                      >
                        <Trash className="size-4" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
              <td />
              <td className="px-2 py-2 text-right text-xs text-slate-600" colSpan={2}>
                Нийт
              </td>
              <td className="px-4 py-2 text-right">
                <Amount value={v.totalDebit} />
              </td>
              <td className="px-4 py-2 text-right">
                <Amount value={v.totalCredit} />
              </td>
              <td />
            </tr>
            <tr className="bg-slate-50">
              <td />
              <td className="px-2 pb-2 text-right text-xs text-slate-600" colSpan={2}>
                Зөрүү (Дт − Кт)
              </td>
              <td className="px-4 pb-2 text-right" colSpan={2}>
                {diff.isZero() ? (
                  new Decimal(v.totalDebit).gt(0) ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CircleCheck className="size-4" /> Тэнцсэн
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">Дүн оруулна уу</span>
                  )
                ) : (
                  <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                    <CircleExclamationPoint className="size-4" />
                    <span className="tabular-nums">{formatMoney(diff.abs())}</span>
                    <span className="text-xs font-normal">({diff.gt(0) ? 'Дт илүү' : 'Кт илүү'})</span>
                  </span>
                )}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
        {!readOnly && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2">
            <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setLines((ls) => [...ls, emptyOpeningLine()])}>
              Мөр нэмэх
            </Button>
            <span className="text-xs text-slate-400">Тэг мөрүүд хадгалагдахгүй. Харилцагчаар задлах бол мөр бүрт харилцагч сонгоно.</span>
          </div>
        )}
      </Card>

      {!readOnly && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            {save.error && !confirm ? (
              <ErrorAlert error={save.error} className="py-1.5" />
            ) : canSubmit ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <CircleCheck className="size-4" /> Тэнцсэн, хадгалахад бэлэн
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                {!dirty ? 'Өөрчлөлт алга' : (v.reason ?? dateError)}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            {data.entry && (
              <Button
                variant="danger"
                icon={<Coins className="size-4" />}
                disabled={save.isPending}
                onClick={() => {
                  save.reset();
                  setConfirm('clear');
                }}
              >
                Эхний үлдэгдэл цуцлах
              </Button>
            )}
            <Button icon={<RotateCcw className="size-4" />} disabled={!dirty || save.isPending} onClick={reset}>
              Буцаах
            </Button>
            <Button
              variant="primary"
              icon={<Save className="size-4" />}
              disabled={!canSubmit}
              loading={save.isPending && !confirm}
              title={canSubmit ? undefined : (v.reason ?? dateError ?? undefined)}
              onClick={() => {
                save.reset();
                if (data.entry) setConfirm('save');
                else void submit(false);
              }}
            >
              Хадгалах
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm === 'save'}
        title="Эхний үлдэгдэл солих"
        confirmLabel="Хадгалах"
        loading={save.isPending}
        error={save.error}
        onConfirm={() => void submit(false)}
        onClose={() => setConfirm(null)}
      >
        <p>
          Одоогийн бичилт <b className="font-mono">{data.entry?.number}</b> сторнодогдож, {formatMoney(v.totalDebit)} төгрөгийн шинэ эхний
          үлдэгдлийн бичилт батлагдана. Үргэлжлүүлэх үү?
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'clear'}
        title="Эхний үлдэгдэл цуцлах"
        confirmLabel="Цуцлах"
        tone="danger"
        loading={save.isPending}
        error={save.error}
        onConfirm={() => void submit(true)}
        onClose={() => setConfirm(null)}
      >
        <p>
          Эхний үлдэгдлийн бичилт <b className="font-mono">{data.entry?.number}</b> сторнодогдоно. Журнал, тайлангаас эхний үлдэгдэл хасагдана.
        </p>
      </ConfirmDialog>
    </div>
  );
}
