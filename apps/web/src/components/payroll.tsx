import { PayrollRunStatusLabel, type PayrollParameters, type PayrollRunStatus } from '@sanhuu/shared';
import { formatMoney } from '@sanhuu/shared';
import { formatDate } from '@/lib/dates';
import { pctLabel } from '@/lib/payroll';
import { Badge, InfoAlert } from './ui';

export function PayrollStatusBadge({ status }: { status: PayrollRunStatus }) {
  const tone = status === 'posted' ? 'green' : status === 'cancelled' ? 'red' : 'amber';
  return <Badge tone={tone}>{PayrollRunStatusLabel[status]}</Badge>;
}

/** parameters.unverified үед харуулах анхааруулга */
export function UnverifiedBanner({ parameters, className }: { parameters: PayrollParameters; className?: string }) {
  if (!parameters.unverified) return null;
  return (
    <InfoAlert tone="amber" className={className}>
      <strong>Хуулийн үзүүлэлт баталгаажаагүй — НДШ/ХХОАТ-ын хувийг шалгана уу.</strong>
      {parameters.note ? <span className="ml-1">{parameters.note}</span> : null}
    </InfoAlert>
  );
}

const money = (v: string): string => formatMoney(v);

/** Хуулийн үзүүлэлтийн хураангуй (унших зорилготой) */
export function ParametersSummary({ parameters, employerRate }: { parameters: PayrollParameters; employerRate?: string }) {
  const item = (label: string, value: string) => (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900 tabular-nums">{value}</dd>
    </div>
  );
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {item('Хүчинтэй огноо', formatDate(parameters.effectiveFrom))}
        {item('Хөдөлмөрийн хөлсний доод хэмжээ', `${money(parameters.minimumWage)} ₮`)}
        {item('НДШ ногдуулах дээд хэмжээ', `${money(String(Number(parameters.minimumWage) * parameters.ndshCeilingMultiplier))} ₮ (×${parameters.ndshCeilingMultiplier})`)}
        {item('Ажилтны НДШ', pctLabel(parameters.employeeNdshRate))}
        {item('Ажил олгогчийн НДШ', pctLabel(employerRate ?? parameters.employerNdshRate))}
      </dl>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium text-slate-600">ХХОАТ-ын шатлал (сарын татвар ногдох орлого)</p>
          <ul className="text-sm text-slate-800 tabular-nums">
            {parameters.pitBrackets.map((b, i) => (
              <li key={i}>
                {b.upTo ? `${money(b.upTo)} ₮ хүртэл` : 'Үлдсэн хэсэг'} — {pctLabel(b.rate)}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-slate-600">ХХОАТ-ын хөнгөлөлт (нийт олговроор)</p>
          <ul className="text-sm text-slate-800 tabular-nums">
            {parameters.pitCredits.map((c, i) => (
              <li key={i}>
                {c.upTo ? `${money(c.upTo)} ₮ хүртэл` : 'Дээш'} — {money(c.credit)} ₮
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
