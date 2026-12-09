import { useId, useState } from 'react';
import Decimal from 'decimal.js';
import { formatMoney } from '@sanhuu/shared';
import { chartScale, compactMoney, periodLabel } from '@/lib/dashboard';

export type ChartSeries = { key: string; label: string; color: string };
export type ChartRow = { period: string; values: Record<string, string> };

const W = 720;
/** Зүүн зай: «-100 мянга» гэх мэт сөрөг урт шошго тасрахгүй байх */
const PAD = { l: 76, r: 12, t: 12, b: 28 };

/**
 * Сар бүрийн бүлэглэсэн баганан график (+ сонголтоор шугам). Нэг тэнхлэг, 0-ээс эхэлнэ.
 * Hover/фокус дээр яг дүнтэй tooltip; доор нь хүснэгтээр нээж болно (хүртээмж).
 */
export function MonthlyChart({
  title,
  bars,
  line,
  rows,
  height = 240,
}: {
  title: string;
  bars: ChartSeries[];
  line?: ChartSeries;
  rows: ChartRow[];
  height?: number;
}) {
  const uid = useId();
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const all = [...bars, ...(line ? [line] : [])];
  const num = (r: ChartRow, k: string) => new Decimal(r.values[k] ?? 0).toNumber();
  const scale = chartScale(rows.flatMap((r) => all.map((s) => num(r, s.key))));
  const innerW = W - PAD.l - PAD.r;
  const innerH = height - PAD.t - PAD.b;
  const y = (v: number) => PAD.t + innerH - ((v - scale.min) / (scale.max - scale.min)) * innerH;
  const slot = innerW / Math.max(rows.length, 1);
  const groupW = slot * 0.7;
  const barW = Math.max(2, Math.min(18, groupW / bars.length - 2));
  const cx = (i: number) => PAD.l + slot * i + slot / 2;
  const linePts = line ? rows.map((r, i) => `${cx(i)},${y(num(r, line.key))}`).join(' ') : '';
  const act = active !== null ? rows[active] : null;
  const allZero = rows.every((r) => all.every((s) => num(r, s.key) === 0));

  return (
    <figure className="viz m-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <figcaption className="text-sm font-semibold text-slate-900">{title}</figcaption>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          {all.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className={line && s.key === line.key ? 'h-0.5 w-3 rounded' : 'size-2.5 rounded-sm'} style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
          <button type="button" className="text-blue-700 hover:underline" onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'График' : 'Хүснэгт'}
          </button>
        </div>
      </div>

      {asTable ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-xs">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="text-left text-slate-500">
                <th scope="col" className="py-1 pr-2 font-medium">Сар</th>
                {all.map((s) => (
                  <th key={s.key} scope="col" className="py-1 pl-2 text-right font-medium">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.period} className="border-t border-slate-100">
                  <th scope="row" className="py-1 pr-2 text-left font-normal">{r.period}</th>
                  {all.map((s) => (
                    <td key={s.key} className="py-1 pl-2 text-right tabular-nums">{formatMoney(r.values[s.key] ?? '0')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : allZero ? (
        <div className="flex items-center justify-center rounded-md border border-dashed border-slate-200 text-sm text-slate-500" style={{ height }}>
          Энэ хугацаанд гүйлгээ алга
        </div>
      ) : (
        <div className="relative" onMouseLeave={() => setActive(null)}>
          <svg viewBox={`0 0 ${W} ${height}`} className="block w-full" role="img" aria-labelledby={`${uid}-t`} style={{ fontSize: 11 }}>
            <title id={`${uid}-t`}>{`${title}: сүүлийн ${rows.length} сар`}</title>
            {scale.ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={t === 0 ? 1.5 : 1} />
                <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fill="var(--viz-text)">{compactMoney(t)}</text>
              </g>
            ))}
            {rows.map((r, i) => (
              <g key={r.period}>
                {active === i && <rect x={PAD.l + slot * i} y={PAD.t} width={slot} height={innerH} fill="var(--viz-grid)" opacity={0.45} />}
                {bars.map((s, bi) => {
                  const v = num(r, s.key);
                  const x = cx(i) - (barW * bars.length + 2 * (bars.length - 1)) / 2 + bi * (barW + 2);
                  const top = y(Math.max(v, 0));
                  const h = Math.max(Math.abs(y(v) - y(0)), v === 0 ? 0 : 1);
                  return <rect key={s.key} x={x} y={top} width={barW} height={h} rx={2} fill={s.color} />;
                })}
                <text x={cx(i)} y={height - 8} textAnchor="middle" fill="var(--viz-text)">
                  {rows.length > 8 && i % 2 === 1 ? '' : r.period.slice(5) + '-р'}
                </text>
              </g>
            ))}
            {line && (
              <>
                <polyline points={linePts} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" />
                {rows.map((r, i) => (
                  <circle key={r.period} cx={cx(i)} cy={y(num(r, line.key))} r={3.5} fill={line.color} stroke="white" strokeWidth={2} />
                ))}
              </>
            )}
            {rows.map((r, i) => (
              <rect
                key={`hit-${r.period}`}
                x={PAD.l + slot * i}
                y={PAD.t}
                width={slot}
                height={innerH + PAD.b}
                fill="transparent"
                tabIndex={0}
                role="presentation"
                aria-label={`${periodLabel(r.period)}: ${all.map((s) => `${s.label} ${formatMoney(r.values[s.key] ?? '0')}`).join(', ')}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              />
            ))}
          </svg>
          {act && active !== null && (
            <div
              role="tooltip"
              className="pointer-events-none absolute top-0 z-10 w-max max-w-56 -translate-x-1/2 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs shadow-md"
              style={{ left: `${Math.min(88, Math.max(12, (cx(active) / W) * 100))}%` }}
            >
              <div className="mb-1 font-semibold text-slate-900">{act.period}</div>
              {all.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-4 text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-sm" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="tabular-nums">{formatMoney(act.values[s.key] ?? '0')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
