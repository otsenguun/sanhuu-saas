import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ExportButtons } from '@/components/ExportButtons';
import { InventoryDocumentPrefix } from '@sanhuu/shared';
import { useItemCard, useItems, useStockBalance, useStockSummary, useWarehouses } from '@/api/hooks';
import { Amount, DateRangeFields, type DateRangeValue } from '@/components/ledger';
import { ItemPicker, Qty, WarehouseSelect } from '@/components/inventory';
import { Card, EmptyState, ErrorAlert, Input, PageHeader, PageLoader } from '@/components/ui';
import { endOfMonthIso, formatDate, startOfYear, today } from '@/lib/dates';
import { formatUnitCost } from '@/lib/inventory';
import { useDebouncedValue } from '@/lib/use-debounced-value';

const th = 'px-3 py-2';
const Head = ({ children }: { children: ReactNode }) => (
  <thead>
    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">{children}</tr>
  </thead>
);
const Label = ({ text, children }: { text: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1">
    <span className="text-xs font-medium text-slate-700">{text}</span>
    {children}
  </label>
);
const cardLink = (itemId: string, extra: Record<string, string> = {}) =>
  `/inventory/reports/item-card?${new URLSearchParams({ itemId, ...extra })}`;

/* ---------------- Үлдэгдэл ---------------- */

export function StockBalancePage() {
  const { data: warehouses = [] } = useWarehouses(true);
  const [date, setDate] = useState(today());
  const [warehouseId, setWarehouseId] = useState('');
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search.trim(), 250);
  const { data, isLoading, error, refetch } = useStockBalance({ date, warehouseId: warehouseId || undefined, search: debounced || undefined });
  const rows = data?.rows ?? [];

  return (
    <div className="max-w-6xl">
      <PageHeader title="Барааны үлдэгдэл" subtitle="Сонгосон огноо хүртэлх үлдэгдэл"
        actions={
          <ExportButtons
            disabled={rows.length === 0}
            orientation="portrait"
            getTable={() => ({
              title: 'Барааны үлдэгдэл',
              period: formatDate(date),
              fileSuffix: [date],
              columns: [
                { header: 'Код', key: 'code', width: 14 },
                { header: 'Бараа', key: 'name', width: 40 },
                { header: 'Агуулах', key: 'wh', width: 24 },
                { header: 'Нэгж', key: 'unit', width: 10 },
                { header: 'Тоо', key: 'qty', type: 'quantity' as const },
                { header: 'Дундаж өртөг', key: 'cost', type: 'money' as const },
                { header: 'Дүн', key: 'amount', type: 'money' as const },
              ],
              rows: rows.map((r) => ({ values: { code: r.itemCode, name: r.itemName, wh: r.warehouseName, unit: r.unit, qty: r.quantity, cost: r.averageCost, amount: r.amount } })),
              totals: [{ name: 'Нийт дүн', amount: data?.totalAmount }],
            })}
          />
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <Label text="Огноо">
            <Input type="date" className="w-40" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Label>
          <Label text="Агуулах">
            <WarehouseSelect warehouses={warehouses} value={warehouseId} allowEmpty onChange={setWarehouseId} className="w-48" />
          </Label>
          <Label text="Хайх">
            <Input className="w-56" placeholder="Код, нэр" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Label>
        </div>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Үлдэгдэл олдсонгүй" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <Head>
                <th className={`${th} w-28`}>Код</th>
                <th className={th}>Бараа</th>
                <th className={th}>Агуулах</th>
                <th className={`${th} w-16`}>Нэгж</th>
                <th className={`${th} w-28 text-right`}>Тоо</th>
                <th className={`${th} w-32 text-right`}>Дундаж өртөг</th>
                <th className={`${th} w-36 text-right`}>Дүн</th>
              </Head>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={`${r.itemId}|${r.warehouseId}`}>
                    <td className="px-3 py-1.5 font-mono text-xs">{r.itemCode}</td>
                    <td className="px-3 py-1.5">
                      <Link to={cardLink(r.itemId, { to: date, ...(warehouseId ? { warehouseId } : {}) })} className="hover:text-blue-700 hover:underline">
                        {r.itemName}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">{r.warehouseName}</td>
                    <td className="px-3 py-1.5">{r.unit}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Qty value={r.quantity} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.averageCost ? formatUnitCost(r.averageCost) : ''}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.amount} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={6} className="px-3 py-2 text-right text-xs text-slate-600">
                    Нийт дүн ({formatDate(data?.date)})
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={data?.totalAmount} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------- Товчоо ---------------- */

export function StockSummaryPage() {
  const { data: warehouses = [] } = useWarehouses(true);
  const [range, setRange] = useState<DateRangeValue>({ from: startOfYear(), to: endOfMonthIso() });
  const [warehouseId, setWarehouseId] = useState('');
  const valid = !!range.from && !!range.to && range.from <= range.to;
  const { data, isLoading, error, refetch } = useStockSummary({ from: range.from, to: range.to, warehouseId: warehouseId || undefined });
  const rows = data?.rows ?? [];
  const t = data?.totals;

  return (
    <div className="max-w-7xl">
      <PageHeader title="Барааны товчоо" subtitle="Эхний үлдэгдэл, орлого, зарлага, эцсийн үлдэгдэл" actions={
          <ExportButtons
            disabled={rows.length === 0}
            getTable={() => ({
              title: 'Барааны товчоо',
              period: `${formatDate(range.from)} – ${formatDate(range.to)}`,
              fileSuffix: [range.from, range.to],
              columns: [
                { header: 'Код', key: 'code', width: 14 },
                { header: 'Бараа', key: 'name', width: 40 },
                { header: 'Нэгж', key: 'unit', width: 10 },
                ...(['open', 'in', 'out', 'close'] as const).flatMap((k) => {
                  const h = { open: 'Эхний', in: 'Орлого', out: 'Зарлага', close: 'Эцсийн' }[k];
                  return [
                    { header: `${h} тоо`, key: `${k}Q`, type: 'quantity' as const },
                    { header: `${h} дүн`, key: `${k}A`, type: 'money' as const },
                  ];
                }),
              ],
              rows: rows.map((r) => ({
                values: {
                  code: r.itemCode, name: r.itemName, unit: r.unit,
                  openQ: r.openingQuantity, openA: r.openingAmount, inQ: r.inQuantity, inA: r.inAmount,
                  outQ: r.outQuantity, outA: r.outAmount, closeQ: r.closingQuantity, closeA: r.closingAmount,
                },
              })),
              totals: t ? [{ name: 'Нийт дүн', openA: t.openingAmount, inA: t.inAmount, outA: t.outAmount, closeA: t.closingAmount }] : [],
            })}
          />
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <DateRangeFields value={range} onChange={setRange} />
          <Label text="Агуулах">
            <WarehouseSelect warehouses={warehouses} value={warehouseId} allowEmpty onChange={setWarehouseId} className="w-48" />
          </Label>
        </div>
        {!valid ? (
          <EmptyState title="Огнооны мужийг зөв оруулна уу" />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Хөдөлгөөн олдсонгүй" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th rowSpan={2} className={`${th} text-left`}>
                    Бараа
                  </th>
                  <th rowSpan={2} className={`${th} w-14 text-left`}>
                    Нэгж
                  </th>
                  {['Эхний үлдэгдэл', 'Орлого', 'Зарлага', 'Эцсийн үлдэгдэл'].map((h) => (
                    <th key={h} colSpan={2} className={`${th} border-l border-slate-200 text-center`}>
                      {h}
                    </th>
                  ))}
                </tr>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  {[0, 1, 2, 3].map((i) => (
                    <FragmentHeads key={i} />
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.itemId}>
                    <td className="px-3 py-1.5">
                      <Link
                        to={cardLink(r.itemId, { from: range.from, to: range.to, ...(warehouseId ? { warehouseId } : {}) })}
                        className="hover:text-blue-700 hover:underline"
                      >
                        <span className="font-mono text-xs text-slate-500">{r.itemCode}</span> {r.itemName}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5">{r.unit}</td>
                    {(
                      [
                        [r.openingQuantity, r.openingAmount],
                        [r.inQuantity, r.inAmount],
                        [r.outQuantity, r.outAmount],
                        [r.closingQuantity, r.closingAmount],
                      ] as const
                    ).map(([q, a], i) => (
                      <PairCells key={i} q={q} a={a} />
                    ))}
                  </tr>
                ))}
              </tbody>
              {t && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                    <td colSpan={2} className="px-3 py-2 text-right text-xs text-slate-600">
                      Нийт дүн
                    </td>
                    {[t.openingAmount, t.inAmount, t.outAmount, t.closingAmount].map((a, i) => (
                      <td key={i} colSpan={2} className="border-l border-slate-200 px-3 py-2 text-right">
                        <Amount value={a} />
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function FragmentHeads() {
  return (
    <>
      <th className={`${th} w-24 border-l border-slate-200 text-right`}>Тоо</th>
      <th className={`${th} w-32 text-right`}>Дүн</th>
    </>
  );
}

function PairCells({ q, a }: { q: string; a: string }) {
  return (
    <>
      <td className="border-l border-slate-100 px-3 py-1.5 text-right">
        <Qty value={q} />
      </td>
      <td className="px-3 py-1.5 text-right">
        <Amount value={a} />
      </td>
    </>
  );
}

/* ---------------- Барааны карт ---------------- */

export function ItemCardPage() {
  const [params, setParams] = useSearchParams();
  const { data: warehouses = [] } = useWarehouses(true);
  const itemsQ = useItems({ pageSize: 200 });
  const itemId = params.get('itemId') ?? '';
  const warehouseId = params.get('warehouseId') ?? '';
  const from = params.get('from') || startOfYear();
  const to = params.get('to') || endOfMonthIso();
  const valid = !!itemId && from <= to;
  const { data, isLoading, error, refetch } = useItemCard(valid ? { itemId, warehouseId: warehouseId || undefined, from, to } : null);

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Барааны карт"
        subtitle={data ? `${data.itemCode} · ${data.itemName} (${data.unit})` : 'Барааны хөдөлгөөн, үлдэгдлийн дараалал'}
        actions={
          <ExportButtons
            disabled={!data}
            getTable={() => ({
              title: 'Барааны карт',
              period: `${data!.itemCode} ${data!.itemName} (${data!.unit}), ${formatDate(from)} – ${formatDate(to)}`,
              fileSuffix: [data!.itemCode, from, to],
              columns: [
                { header: 'Огноо', key: 'date', type: 'date' as const },
                { header: 'Баримт', key: 'num', width: 16 },
                { header: 'Агуулах', key: 'wh', width: 10 },
                { header: 'Тайлбар', key: 'desc', width: 40 },
                { header: 'Орлого', key: 'inQ', type: 'quantity' as const },
                { header: 'Зарлага', key: 'outQ', type: 'quantity' as const },
                { header: 'Нэгж өртөг', key: 'cost', type: 'money' as const },
                { header: 'Дүн (+/−)', key: 'amount', type: 'money' as const },
                { header: 'Үлдэгдэл тоо', key: 'balQ', type: 'quantity' as const },
                { header: 'Үлдэгдэл дүн', key: 'balA', type: 'money' as const },
              ],
              rows: [
                { values: { desc: 'Эхний үлдэгдэл', balQ: data!.openingQuantity, balA: data!.openingAmount } },
                ...data!.rows.map((r) => ({
                  values: {
                    date: r.date, num: r.documentNumber, wh: r.warehouseCode, desc: r.description, inQ: r.inQuantity,
                    outQ: r.outQuantity, cost: r.unitCost, amount: r.amount, balQ: r.balanceQuantity, balA: r.balanceAmount,
                  },
                })),
              ],
              totals: [{ desc: 'Эцсийн үлдэгдэл', balQ: data!.closingQuantity, balA: data!.closingAmount }],
            })}
          />
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <Label text="Бараа">
            <ItemPicker items={itemsQ.data?.items ?? []} value={itemId} onChange={(v) => update({ itemId: v })} className="w-72" />
          </Label>
          <Label text="Агуулах">
            <WarehouseSelect warehouses={warehouses} value={warehouseId} allowEmpty onChange={(v) => update({ warehouseId: v })} className="w-48" />
          </Label>
          <DateRangeFields value={{ from, to }} onChange={(r) => update({ from: r.from, to: r.to })} />
        </div>
        {!itemId ? (
          <EmptyState title="Бараа сонгоно уу" />
        ) : !valid ? (
          <EmptyState title="Огнооны мужийг зөв оруулна уу" />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : data ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <Head>
                <th className={`${th} w-24`}>Огноо</th>
                <th className={`${th} w-32`}>Баримт</th>
                <th className={`${th} w-16`}>Агуулах</th>
                <th className={th}>Тайлбар</th>
                <th className={`${th} w-24 text-right`}>Орлого</th>
                <th className={`${th} w-24 text-right`}>Зарлага</th>
                <th className={`${th} w-28 text-right`}>Нэгж өртөг</th>
                <th className={`${th} w-32 text-right`}>Дүн (+/−)</th>
                <th className={`${th} w-28 text-right`}>Үлдэгдэл тоо</th>
                <th className={`${th} w-32 text-right`}>Үлдэгдэл дүн</th>
              </Head>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-slate-50/60 text-slate-600">
                  <td colSpan={8} className="px-3 py-1.5 text-xs font-medium">
                    Эхний үлдэгдэл
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Qty value={data.openingQuantity} />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={data.openingAmount} />
                  </td>
                </tr>
                {data.rows.map((r, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(r.date)}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">
                      <Link to={`/inventory/documents/${r.documentId}`} className="text-blue-700 hover:underline" title={InventoryDocumentPrefix[r.documentType]}>
                        {r.documentNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5">{r.warehouseCode}</td>
                    <td className="max-w-xs truncate px-3 py-1.5">{r.description}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Qty value={r.inQuantity} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Qty value={r.outQuantity} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatUnitCost(r.unitCost)}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.amount} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Qty value={r.balanceQuantity} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={r.balanceAmount} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={8} className="px-3 py-2 text-right text-xs text-slate-600">
                    Эцсийн үлдэгдэл
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Qty value={data.closingQuantity} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Amount value={data.closingAmount} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
