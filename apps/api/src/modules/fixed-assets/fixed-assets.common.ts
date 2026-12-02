import { sql } from 'drizzle-orm';
import type { Tx } from '../../db/db.service';

/** Хөрөнгө бүрийн posted run-уудын элэгдлийн нийлбэр (санхүүгийн, татварын). `maxYm` = year*12+month-ийн дээд хязгаар (оруулаад). */
export async function postedSums(
  tx: Tx,
  companyId: string,
  opts: { assetIds?: string[]; maxYm?: number } = {},
): Promise<Map<string, { dep: string; tax: string }>> {
  const conds = [sql`l.company_id = ${companyId}`, sql`r.status = 'posted'`];
  if (opts.assetIds) {
    if (!opts.assetIds.length) return new Map();
    conds.push(sql`l.asset_id in (${sql.join(opts.assetIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
  }
  if (opts.maxYm !== undefined) conds.push(sql`(r.year * 12 + r.month) <= ${opts.maxYm}`);
  const res = await tx.execute(sql`
    select l.asset_id as asset_id, coalesce(sum(l.amount), 0)::text as dep, coalesce(sum(l.tax_amount), 0)::text as tax
    from fixed_assets.depreciation_lines l
    join fixed_assets.depreciation_runs r on r.company_id = l.company_id and r.id = l.run_id
    where ${sql.join(conds, sql` and `)}
    group by l.asset_id`);
  return new Map((res.rows as { asset_id: string; dep: string; tax: string }[]).map((r) => [r.asset_id, { dep: r.dep, tax: r.tax }]));
}

/** 'YYYY-MM' -> year*12+month */
export const ymIndex = (ym: string): number => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));

/** Огнооны сарын индекс */
export const dateIndex = (d: string): number => ymIndex(d.slice(0, 7));

/** Элэгдэл эхлэх сарын индекс: inServiceDate-ийн дараагийн сар, openingPeriod өгсөн бол max(.., openingPeriod+1) */
export function depreciationStartIndex(inServiceDate: string, openingPeriod: string | null): number {
  const s = dateIndex(inServiceDate) + 1;
  return openingPeriod ? Math.max(s, ymIndex(openingPeriod) + 1) : s;
}

/** Сарын сүүлийн өдөр мөн эсэх */
export function isMonthEnd(d: string): boolean {
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7));
  return Number(d.slice(8, 10)) === new Date(Date.UTC(y, m, 0)).getUTCDate();
}
