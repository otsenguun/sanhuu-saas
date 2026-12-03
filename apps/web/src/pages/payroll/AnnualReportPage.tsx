import { useState } from 'react';
import { Printer } from 'lucide-react';
import { useAnnualPayroll } from '@/api/hooks';
import { FaHead } from '@/components/fixed-assets';
import { Amount } from '@/components/ledger';
import { Button, Card, EmptyState, ErrorAlert, Field, Input, PageHeader, PageLoader } from '@/components/ui';
import { currentYear } from '@/lib/dates';

export function AnnualPayrollReportPage() {
  const [year, setYear] = useState(String(currentYear()));
  const yearNum = Number(year);
  const valid = Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2100;
  const { data, isLoading, error, refetch } = useAnnualPayroll(valid ? yearNum : currentYear());
  const cell = 'px-3 py-1.5 text-right';

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Жилийн цалингийн тайлан"
        subtitle="Ажилтан бүрийн жилийн нийлбэр (батлагдсан тооцоо) — ХХОАТ-ын жилийн тайланд"
        actions={
          <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
            Хэвлэх
          </Button>
        }
      />
      <Card>
        <div className="flex items-end gap-3 border-b border-slate-200 p-3 print:hidden">
          <Field label="Жил" htmlFor="ann-year">
            <Input id="ann-year" inputMode="numeric" className="w-24" value={year} invalid={!valid} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          </Field>
        </div>
        {!valid ? (
          <EmptyState title="Жилийг зөв оруулна уу" />
        ) : isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title={`${yearNum} онд батлагдсан цалин байхгүй`} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <FaHead>
                <th className="w-24 px-3 py-2">Код</th>
                <th className="px-3 py-2">Ажилтан</th>
                <th className="w-28 px-3 py-2">Регистр</th>
                <th className="w-16 px-3 py-2 text-right">Сар</th>
                <th className="px-3 py-2 text-right">Нийт олговор</th>
                <th className="px-3 py-2 text-right">НДШ (ажилтан)</th>
                <th className="px-3 py-2 text-right">НДШ (ажил олгогч)</th>
                <th className="px-3 py-2 text-right">ХХОАТ (өмнө)</th>
                <th className="px-3 py-2 text-right">Хөнгөлөлт</th>
                <th className="px-3 py-2 text-right">ХХОАТ</th>
                <th className="px-3 py-2 text-right">Гарт олгосон</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.employeeId}>
                    <td className="px-3 py-1.5 font-mono text-xs">{r.employeeCode}</td>
                    <td className="px-3 py-1.5">{r.employeeName}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{r.registrationNumber}</td>
                    <td className={cell}>{r.months}</td>
                    <td className={cell}><Amount value={r.gross} /></td>
                    <td className={cell}><Amount value={r.employeeNdsh} /></td>
                    <td className={cell}><Amount value={r.employerNdsh} /></td>
                    <td className={cell}><Amount value={r.pitBeforeCredit} /></td>
                    <td className={cell}><Amount value={r.pitCredit} /></td>
                    <td className={cell}><Amount value={r.pit} /></td>
                    <td className={cell}><Amount value={r.net} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                  <td className="px-3 py-2" colSpan={4}>Нийт</td>
                  <td className={cell}><Amount value={data.totals.gross} /></td>
                  <td className={cell}><Amount value={data.totals.employeeNdsh} /></td>
                  <td className={cell}><Amount value={data.totals.employerNdsh} /></td>
                  <td className={cell}><Amount value={data.totals.pitBeforeCredit} /></td>
                  <td className={cell}><Amount value={data.totals.pitCredit} /></td>
                  <td className={cell}><Amount value={data.totals.pit} /></td>
                  <td className={cell}><Amount value={data.totals.net} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
