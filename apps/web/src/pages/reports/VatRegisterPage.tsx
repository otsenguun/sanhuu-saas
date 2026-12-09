import { ExportButtons } from '@/components/ExportButtons';
import Decimal from 'decimal.js';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Percent } from 'lucide-react';
import { VatResultLabel, formatMoney, type VatRegisterSection } from '@sanhuu/shared';
import { useCurrentCompany, useVatRegister } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { invoicePath } from '@/lib/invoicing';
import { Badge, Card, ErrorAlert, Input, PageHeader, PageLoader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import { MONTH_NAMES, currentYear, formatDate, today } from '@/lib/dates';

function Section({ title, section, kind }: { title: string; section: VatRegisterSection; kind: 'sales' | 'purchase' }) {
  const purchase = kind === 'purchase';
  return (
    <Card className="mt-4 print:border-0 print:shadow-none">
      <h2 className="border-b border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800">{title}</h2>
      {section.rows.length === 0 ? (
        <p className="px-3 py-4 text-sm text-slate-500">Энэ сард бүртгэл алга.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm print:text-[10px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="w-24 px-3 py-2">Огноо</th>
                <th className="w-36 px-3 py-2">Нэхэмжлэх</th>
                {purchase && <th className="w-32 px-3 py-2">Нийлүүлэгчийн №</th>}
                <th className="px-3 py-2">{purchase ? 'Нийлүүлэгч' : 'Худалдан авагч'}</th>
                <th className="w-24 px-3 py-2">Регистр</th>
                <th className="w-32 px-3 py-2 text-right">НӨАТ-тай борлуулалт / худалдан авалт</th>
                <th className="w-28 px-3 py-2 text-right">0%</th>
                <th className="w-28 px-3 py-2 text-right">Чөлөөлөгдсөн</th>
                <th className="w-28 px-3 py-2 text-right">НӨАТ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {section.rows.map((r, i) => (
                <tr key={`${r.invoiceId}-${i}`} className={cn(r.isCancellation && 'text-red-700')}>
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(r.date)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">
                    <Link to={invoicePath(r.kind, r.invoiceId)} className="hover:underline print:text-black">
                      {r.number}
                    </Link>
                    {r.isCancellation && <Badge tone="red" className="ml-1">Цуцлалт</Badge>}
                  </td>
                  {purchase && <td className="px-3 py-1.5">{r.supplierInvoiceNumber}</td>}
                  <td className="px-3 py-1.5">{r.partnerName}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{r.partnerRegistrationNumber}</td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={r.taxableNet} blankZero />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={r.zeroRatedNet} blankZero />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={r.exemptNet} blankZero />
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium">
                    <Amount value={r.vat} blankZero />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                <td colSpan={purchase ? 5 : 4} className="px-3 py-2 text-right">
                  Нийт дүн
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={section.totals.taxableNet} />
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={section.totals.zeroRatedNet} />
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={section.totals.exemptNet} />
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={section.totals.vat} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

export function VatRegisterPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const yearParam = Number(params.get('year'));
  const monthParam = Number(params.get('month'));
  const year = Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100 ? yearParam : currentYear();
  const month = Number.isInteger(monthParam) && monthParam >= 1 && monthParam <= 12 ? monthParam : Number(today().slice(5, 7));
  const query = useMemo(() => ({ year, month }), [year, month]);
  const { data, isLoading, error, refetch, isFetching } = useVatRegister(query);

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };

  const diffTone = data?.result === 'payable' ? 'text-red-700' : data?.result === 'refundable' ? 'text-emerald-700' : 'text-slate-700';

  return (
    <div className="max-w-6xl">
      <div className="print:hidden">
        <PageHeader
          title="НӨАТ-ын бүртгэл"
          subtitle="Сарын борлуулалтын НӨАТ (төлөх) ба худалдан авалтын НӨАТ (хасагдах)"
          actions={
            <ExportButtons disabled={!data} getTable={() => {
                const sec = (title: string, s: VatRegisterSection) => [
                  { values: { date: title } },
                  ...s.rows.map((r) => ({
                    values: {
                      date: r.date,
                      num: r.number + (r.isCancellation ? ' (цуцлалт)' : ''),
                      sup: r.supplierInvoiceNumber,
                      partner: r.partnerName,
                      reg: r.partnerRegistrationNumber,
                      taxable: r.taxableNet,
                      zero: r.zeroRatedNet,
                      exempt: r.exemptNet,
                      vat: r.vat,
                    },
                    level: 1,
                  })),
                  { values: { partner: 'Нийт дүн', taxable: s.totals.taxableNet, zero: s.totals.zeroRatedNet, exempt: s.totals.exemptNet, vat: s.totals.vat } },
                ];
                return {
                  title: 'НӨАТ-ын бүртгэл',
                  period: `${year} оны ${MONTH_NAMES[month - 1]}`,
                  fileSuffix: [String(year), String(month).padStart(2, '0')],
                  columns: [
                    { header: 'Огноо', key: 'date', type: 'date' as const },
                    { header: 'Нэхэмжлэх', key: 'num', width: 18 },
                    { header: 'Нийлүүлэгчийн №', key: 'sup', width: 18 },
                    { header: 'Харилцагч', key: 'partner', width: 35 },
                    { header: 'Регистр', key: 'reg', width: 14 },
                    { header: 'НӨАТ-тай борлуулалт / худалдан авалт', key: 'taxable', type: 'money' as const },
                    { header: '0%', key: 'zero', type: 'money' as const },
                    { header: 'Чөлөөлөгдсөн', key: 'exempt', type: 'money' as const },
                    { header: 'НӨАТ', key: 'vat', type: 'money' as const },
                  ],
                  rows: [...sec('Борлуулалт — НӨАТ-ын өглөг (төлөх)', data!.output), ...sec('Худалдан авалт — НӨАТ-ын авлага (хасагдах)', data!.input)],
                  totals: [
                    { partner: 'Борлуулалтын НӨАТ', vat: data!.outputVat },
                    { partner: 'Худалдан авалтын НӨАТ', vat: data!.inputVat },
                    { partner: VatResultLabel[data!.result], vat: data!.difference },
                  ],
                };
              }} />
          }
        />
      </div>
      <div className="mb-3 hidden text-center print:block">
        <div className="text-sm">{company?.name}</div>
        <h1 className="text-lg font-bold uppercase">НӨАТ-ын бүртгэл</h1>
        <div className="text-sm">
          {year} оны {month}-р сар
        </div>
      </div>

      <Card className="print:hidden">
        <div className="flex flex-wrap items-end gap-3 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Он</span>
            <Input type="number" min={2000} max={2100} className="w-28" value={year} onChange={(e) => setParam({ year: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Сар</span>
            <Select className="w-52" value={month} onChange={(e) => setParam({ month: e.target.value })}>
              {MONTH_NAMES.map((n, i) => (
                <option key={n} value={i + 1}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </Card>

      {isLoading ? (
        <PageLoader />
      ) : error ? (
        <ErrorAlert className="mt-3" error={error} onRetry={() => void refetch()} />
      ) : data ? (
        <div className={cn('transition-opacity', isFetching && 'opacity-60')}>
          <Section title="Борлуулалт — НӨАТ-ын өглөг (төлөх)" section={data.output} kind="sales" />
          <Section title="Худалдан авалт — НӨАТ-ын авлага (хасагдах)" section={data.input} kind="purchase" />

          <Card className="mt-4 p-4">
            <dl className="ml-auto w-full max-w-md space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-600">Борлуулалтын НӨАТ</dt>
                <dd>
                  <Amount value={data.outputVat} />
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Хасагдах НӨАТ</dt>
                <dd>
                  <Amount value={data.inputVat} />
                </dd>
              </div>
              <div className={cn('flex justify-between border-t border-slate-300 pt-1.5 text-base font-semibold', diffTone)}>
                <dt className="flex items-center gap-2">
                  <Percent className="size-4" /> {VatResultLabel[data.result]}
                </dt>
                <dd className="tabular-nums">{formatMoney(new Decimal(data.difference).abs())}</dd>
              </div>
            </dl>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
