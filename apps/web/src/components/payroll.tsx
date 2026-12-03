import { NdshComponentLabel, PayrollRunStatusLabel, type InsuredType, type NdshBreakdown, type NdshComponent, type PayrollParameters, type PayrollRunStatus } from '@sanhuu/shared';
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
export function ParametersSummary({ parameters, insuredTypes }: { parameters: PayrollParameters; insuredTypes?: InsuredType[] }) {
  const item = (label: string, value: string) => (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900 tabular-nums">{value}</dd>
    </div>
  );
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {item('Хүчинтэй огноо', formatDate(parameters.effectiveFrom))}
        {item('Хөдөлмөрийн хөлсний доод хэмжээ', `${money(parameters.minimumWage)} ₮`)}
        {item('НДШ ногдуулах дээд хэмжээ', `${money(String(Number(parameters.minimumWage) * parameters.ndshCeilingMultiplier))} ₮ (×${parameters.ndshCeilingMultiplier})`)}
      </dl>
      {insuredTypes && insuredTypes.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-slate-600">Даатгуулагчийн төрөл (НДШ-ийн хувь: ажил олгогч / ажилтан)</p>
          <InsuredTypesTable types={insuredTypes} />
        </div>
      )}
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

const COMPONENTS: NdshComponent[] = ['pension', 'benefit', 'unemployment', 'health'];
const SHORT: Record<NdshComponent, string> = { pension: 'Тэтгэвэр', benefit: 'Тэтгэмж', unemployment: 'Ажилгүйдэл', health: 'Эрүүл мэнд' };

/** Даатгуулагчийн төрлийн хүснэгт (унших зорилготой): бүрэлдэхүүн тус бүрт ажил олгогч / ажилтан хувь */
export function InsuredTypesTable({ types }: { types: InsuredType[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-slate-200">
      <table className="w-full text-xs">
        <thead className="bg-slate-50 text-left text-slate-600">
          <tr>
            <th className="px-2 py-1.5">Код</th>
            <th className="px-2 py-1.5">Нэр</th>
            {COMPONENTS.map((c) => (
              <th key={c} className="px-2 py-1.5 text-right" title={NdshComponentLabel[c]}>
                {SHORT[c]}
              </th>
            ))}
            <th className="px-2 py-1.5 text-center" title={NdshComponentLabel.accident}>
              ҮОМШӨ
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {types.map((t) => (
            <tr key={t.code}>
              <td className="px-2 py-1 font-mono">{t.code}</td>
              <td className="px-2 py-1 text-slate-700">{t.name}</td>
              {COMPONENTS.map((c) => (
                <td key={c} className="px-2 py-1 text-right whitespace-nowrap tabular-nums">
                  {Number(t.rates[c].employer)} / {Number(t.rates[c].employee)}
                </td>
              ))}
              <td className="px-2 py-1 text-center">{t.accident ? 'тийм' : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Мөрийн НДШ-ийн задаргаа (бүрэлдэхүүн бүрээр ажил олгогч / ажилтан) */
export function NdshBreakdownTable({ breakdown, accidentRate, employeeTotal, employerTotal }: { breakdown: NdshBreakdown; accidentRate: string; employeeTotal: string; employerTotal: string }) {
  const cellCls = 'px-2 py-1 text-right tabular-nums';
  return (
    <table className="text-xs">
      <thead className="text-slate-600">
        <tr>
          <th className="px-2 py-1 text-left">НДШ-ийн задаргаа</th>
          <th className="px-2 py-1 text-right">Ажил олгогч</th>
          <th className="px-2 py-1 text-right">Ажилтан</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {COMPONENTS.map((c) => (
          <tr key={c}>
            <td className="px-2 py-1">{NdshComponentLabel[c]}</td>
            <td className={cellCls}>{money(breakdown[c].employer)}</td>
            <td className={cellCls}>{money(breakdown[c].employee)}</td>
          </tr>
        ))}
        <tr>
          <td className="px-2 py-1">
            {NdshComponentLabel.accident} ({pctLabel(accidentRate)})
          </td>
          <td className={cellCls}>{money(breakdown.accident)}</td>
          <td className={cellCls}>—</td>
        </tr>
        <tr className="font-semibold">
          <td className="px-2 py-1">Нийт</td>
          <td className={cellCls}>{money(employerTotal)}</td>
          <td className={cellCls}>{money(employeeTotal)}</td>
        </tr>
      </tbody>
    </table>
  );
}
