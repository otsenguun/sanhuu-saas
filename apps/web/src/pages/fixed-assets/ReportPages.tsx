import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ExportButtons } from '@/components/ExportButtons';
import { AssetStatus, AssetStatusLabel } from '@sanhuu/shared';
import { useAssetCategories, useAssetDepreciationReport, useAssetRegister } from '@/api/hooks';
import { AssetStatusBadge, CategorySelect, FaHead } from '@/components/fixed-assets';
import { Amount } from '@/components/ledger';
import { Card, EmptyState, ErrorAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { formatDate, today } from '@/lib/dates';

const Label = ({ text, children }: { text: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1">
    <span className="text-xs font-medium text-slate-700">{text}</span>
    {children}
  </label>
);
const assetLink = (id: string, text: string) => (
  <Link to={`/fixed-assets/assets/${id}`} className="hover:text-blue-700 hover:underline">
    {text}
  </Link>
);

export function AssetRegisterPage() {
  const { data: categories = [] } = useAssetCategories(true);
  const [date, setDate] = useState(today());
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<AssetStatus | ''>('');
  const { data, isLoading, error, refetch } = useAssetRegister({ date, categoryId: categoryId || undefined, status: status || undefined });
  const rows = data?.rows ?? [];

  return (
    <div className="max-w-7xl">
      <PageHeader title="Хөрөнгийн бүртгэл" subtitle="Сонгосон огноо дахь өртөг, хуримтлагдсан элэгдэл, цэвэр дүн"
        actions={
          <ExportButtons
            disabled={rows.length === 0}
            getTable={() => ({
              title: 'Хөрөнгийн бүртгэл',
              period: formatDate(date),
              fileSuffix: [date],
              columns: [
                { header: 'Дугаар', key: 'code', width: 14 },
                { header: 'Нэр', key: 'name', width: 36 },
                { header: 'Ангилал', key: 'cat', width: 24 },
                { header: 'Төлөв', key: 'status', width: 18 },
                { header: 'Ашиглалтад', key: 'date', type: 'date' as const },
                { header: 'Өртөг', key: 'cost', type: 'money' as const },
                { header: 'Хуримтлагдсан', key: 'acc', type: 'money' as const },
                { header: 'Цэвэр дүн', key: 'nbv', type: 'money' as const },
                { header: 'Татварын хуримтлал', key: 'tacc', type: 'money' as const },
                { header: 'Татварын цэвэр дүн', key: 'tnbv', type: 'money' as const },
              ],
              rows: rows.map((r) => ({
                values: {
                  code: r.code, name: r.name, cat: r.categoryName, status: AssetStatusLabel[r.status], date: r.inServiceDate,
                  cost: r.cost, acc: r.accumulatedDepreciation, nbv: r.netBookValue, tacc: r.taxAccumulatedDepreciation, tnbv: r.taxNetBookValue,
                },
              })),
              totals: data
                ? [{ code: 'Нийт', cost: data.totals.cost, acc: data.totals.accumulatedDepreciation, nbv: data.totals.netBookValue, tacc: data.totals.taxAccumulatedDepreciation, tnbv: data.totals.taxNetBookValue }]
                : [],
            })}
          />
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <Label text="Огноо">
            <Input type="date" className="w-40" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Label>
          <Label text="Ангилал">
            <CategorySelect categories={categories} value={categoryId} allowEmpty onChange={setCategoryId} className="w-56" />
          </Label>
          <Label text="Төлөв">
            <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value as AssetStatus | '')}>
              <option value="">Данснаас хассанаас бусад</option>
              {AssetStatus.options.filter((s) => s !== 'draft').map((s) => (
                <option key={s} value={s}>
                  {AssetStatusLabel[s]}
                </option>
              ))}
            </Select>
          </Label>
        </div>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Хөрөнгө олдсонгүй" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <FaHead>
                <th className="w-28 px-3 py-2">Дугаар</th>
                <th className="px-3 py-2">Нэр</th>
                <th className="px-3 py-2">Ангилал</th>
                <th className="w-32 px-3 py-2">Төлөв</th>
                <th className="w-28 px-3 py-2">Ашиглалтад</th>
                <th className="px-3 py-2 text-right">Өртөг</th>
                <th className="px-3 py-2 text-right">Хуримтлагдсан</th>
                <th className="px-3 py-2 text-right">Цэвэр дүн</th>
                <th className="px-3 py-2 text-right">Татварын хуримтлал</th>
                <th className="px-3 py-2 text-right">Татварын цэвэр дүн</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.assetId}>
                    <td className="px-3 py-1.5 font-mono text-xs">{r.code}</td>
                    <td className="px-3 py-1.5">{assetLink(r.assetId, r.name)}</td>
                    <td className="px-3 py-1.5 text-slate-600">{r.categoryName}</td>
                    <td className="px-3 py-1.5"><AssetStatusBadge status={r.status} /></td>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(r.inServiceDate)}</td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.cost} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.accumulatedDepreciation} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.netBookValue} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.taxAccumulatedDepreciation} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.taxNetBookValue} /></td>
                  </tr>
                ))}
              </tbody>
              {data && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                    <td className="px-3 py-2" colSpan={5}>Нийт</td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.cost} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.accumulatedDepreciation} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.netBookValue} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.taxAccumulatedDepreciation} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.taxNetBookValue} /></td>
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

export function AssetDepreciationReportPage() {
  const { data: categories = [] } = useAssetCategories(true);
  const t = today();
  const [from, setFrom] = useState(`${t.slice(0, 4)}-01`);
  const [to, setTo] = useState(t.slice(0, 7));
  const [categoryId, setCategoryId] = useState('');
  const valid = /^\d{4}-\d{2}$/.test(from) && /^\d{4}-\d{2}$/.test(to) && from <= to;
  const { data, isLoading, error, refetch } = useAssetDepreciationReport({ from, to, categoryId: categoryId || undefined });
  const rows = data?.rows ?? [];

  return (
    <div className="max-w-6xl">
      <PageHeader title="Элэгдлийн тайлан" subtitle="Санхүүгийн болон татварын элэгдэл, ААНОАТ-ын зөрүү"
        actions={
          <ExportButtons
            disabled={rows.length === 0}
            orientation="portrait"
            getTable={() => ({
              title: 'Элэгдлийн тайлан',
              period: `${from} – ${to}`,
              fileSuffix: [from, to],
              columns: [
                { header: 'Дугаар', key: 'code', width: 14 },
                { header: 'Нэр', key: 'name', width: 36 },
                { header: 'Ангилал', key: 'cat', width: 24 },
                { header: 'Санхүүгийн', key: 'amount', type: 'money' as const },
                { header: 'Татварын', key: 'tax', type: 'money' as const },
                { header: 'Зөрүү', key: 'diff', type: 'money' as const },
              ],
              rows: rows.map((r) => ({ values: { code: r.code, name: r.name, cat: r.categoryName, amount: r.amount, tax: r.taxAmount, diff: r.difference } })),
              totals: data ? [{ code: 'Нийт', amount: data.totals.amount, tax: data.totals.taxAmount, diff: data.totals.difference }] : [],
            })}
          />
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <Label text="Эхлэх сар">
            <Input type="month" className="w-40" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Label>
          <Label text="Дуусах сар">
            <Input type="month" className="w-40" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Label>
          <Label text="Ангилал">
            <CategorySelect categories={categories} value={categoryId} allowEmpty onChange={setCategoryId} className="w-56" />
          </Label>
        </div>
        {!valid ? (
          <EmptyState title="Хугацааг зөв сонгоно уу" />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Энэ хугацаанд бодогдсон элэгдэл байхгүй" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <FaHead>
                <th className="w-28 px-3 py-2">Дугаар</th>
                <th className="px-3 py-2">Нэр</th>
                <th className="px-3 py-2">Ангилал</th>
                <th className="px-3 py-2 text-right">Санхүүгийн</th>
                <th className="px-3 py-2 text-right">Татварын</th>
                <th className="px-3 py-2 text-right">Зөрүү</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.assetId}>
                    <td className="px-3 py-1.5 font-mono text-xs">{r.code}</td>
                    <td className="px-3 py-1.5">{assetLink(r.assetId, r.name)}</td>
                    <td className="px-3 py-1.5 text-slate-600">{r.categoryName}</td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.amount} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.taxAmount} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.difference} /></td>
                  </tr>
                ))}
              </tbody>
              {data && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                    <td className="px-3 py-2" colSpan={3}>Нийт</td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.amount} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.taxAmount} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={data.totals.difference} /></td>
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
