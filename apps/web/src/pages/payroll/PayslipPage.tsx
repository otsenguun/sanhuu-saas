import { ArrowLeft, Printer } from 'lucide-react';
import { useParams } from 'react-router';
import { formatMoney, PayrollRunStatusLabel } from '@sanhuu/shared';
import { usePayslip } from '@/api/hooks';
import { Amount } from '@/components/ledger';
import { Button, ErrorAlert, LinkButton, PageLoader } from '@/components/ui';
import { monthName } from '@/lib/dates';

export function PayslipPage() {
  const { id, employeeId } = useParams();
  const { data, isLoading, error, refetch } = usePayslip(id, employeeId);
  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorAlert error={error ?? 'Цалингийн хуудас олдсонгүй'} onRetry={() => void refetch()} />;
  const l = data.line;

  const row = (label: string, value: string, opts: { strong?: boolean; blankZero?: boolean } = {}) => (
    <tr className={opts.strong ? 'border-t border-slate-400 font-semibold' : undefined}>
      <td className="py-1 pr-4">{label}</td>
      <td className="py-1 text-right">
        <Amount value={value} blankZero={opts.blankZero} />
      </td>
    </tr>
  );

  return (
    <div className="max-w-3xl">
      <div className="mb-4 flex gap-2 print:hidden">
        <LinkButton to={`/payroll/runs/${id}`} icon={<ArrowLeft className="size-4" />}>
          Тооцоо руу буцах
        </LinkButton>
        <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
          Хэвлэх
        </Button>
      </div>
      <article className="rounded-lg border border-slate-200 bg-white p-8 text-sm text-slate-900 print:border-0 print:p-0">
        <header className="mb-6 border-b border-slate-300 pb-4">
          <p className="text-xs text-slate-500">{data.companyName}</p>
          <h1 className="text-xl font-semibold">
            Цалингийн хуудас — {data.year} оны {monthName(data.month)}
          </h1>
          {data.status !== 'posted' && <p className="mt-1 text-xs text-amber-700">Төлөв: {PayrollRunStatusLabel[data.status]} (батлагдаагүй)</p>}
        </header>
        <dl className="mb-6 grid grid-cols-2 gap-x-8 gap-y-1">
          <div className="flex justify-between"><dt className="text-slate-500">Ажилтан</dt><dd>{l.employeeName}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">Код</dt><dd>{l.employeeCode}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">Регистр</dt><dd>{l.registrationNumber}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">Албан тушаал</dt><dd>{l.position ?? '—'}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">Ажилласан өдөр</dt><dd>{l.workedDays} / {data.scheduledDays}</dd></div>
        </dl>
        <div className="grid gap-8 md:grid-cols-2 print:grid-cols-2">
          <table className="w-full">
            <thead>
              <tr><th colSpan={2} className="pb-1 text-left text-xs font-semibold text-slate-500 uppercase">Олговор</th></tr>
            </thead>
            <tbody>
              {row('Үндсэн цалин', l.baseSalary)}
              {row('Бодогдсон цалин', l.earned)}
              {row('Илүү цаг', l.overtime, { blankZero: true })}
              {row('Бонус', l.bonus, { blankZero: true })}
              {row('Бусад нэмэгдэл', l.otherAdditions, { blankZero: true })}
              {Number(l.vacationPay) > 0 && row(`Ээлжийн амралтын олговор (${l.vacationDays} өдөр × ${formatMoney(l.averageDailyWage)})`, l.vacationPay)}
              {row('Нийт олговор', l.gross, { strong: true })}
            </tbody>
          </table>
          <table className="w-full">
            <thead>
              <tr><th colSpan={2} className="pb-1 text-left text-xs font-semibold text-slate-500 uppercase">Суутгал</th></tr>
            </thead>
            <tbody>
              {row('НДШ (ажилтан)', l.employeeNdsh)}
              {row('ХХОАТ (хөнгөлөлтийн өмнө)', l.pitBeforeCredit)}
              {row('ХХОАТ-ын хөнгөлөлт', l.pitCredit, { blankZero: true })}
              {row('ХХОАТ', l.pit)}
              {row('Урьдчилгаа', l.advance, { blankZero: true })}
              {row('Бусад суутгал', l.otherDeductions, { blankZero: true })}
            </tbody>
          </table>
        </div>
        <div className="mt-6 flex items-center justify-between border-t-2 border-slate-800 pt-3 text-base font-semibold">
          <span>Гарт олгох дүн</span>
          <Amount value={l.net} />
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Ажил олгогчийн НДШ (ажилтнаас суутгаагүй): <Amount value={l.employerNdsh} />
        </p>
        {l.note && <p className="mt-2 text-xs text-slate-600">Тэмдэглэл: {l.note}</p>}
        <div className="mt-12 grid grid-cols-2 gap-8 text-xs text-slate-500">
          <div className="border-t border-slate-400 pt-1">Нягтлан бодогч</div>
          <div className="border-t border-slate-400 pt-1">Ажилтан (гарын үсэг)</div>
        </div>
      </article>
    </div>
  );
}
