import { Injectable } from '@nestjs/common';
import type { AssetRegisterQuery, AssetRegisterReport } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { assetCategories, assets } from '../../../db/schema';
import { dateIndex, isMonthEnd, postedSums, ymIndex } from '../fixed-assets.common';

const money = (v: Decimal) => v.toFixed(2);

@Injectable()
export class RegisterService {
  constructor(private readonly dbs: DbService) {}

  register(companyId: string, q: AssetRegisterQuery): Promise<AssetRegisterReport> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select({ a: assets, categoryName: assetCategories.name })
        .from(assets)
        .innerJoin(assetCategories, and(eq(assetCategories.companyId, assets.companyId), eq(assetCategories.id, assets.categoryId)))
        .where(
          and(
            eq(assets.companyId, companyId),
            inArray(assets.status, ['active', 'disposed']),
            lte(assets.inServiceDate, q.date),
            or(isNull(assets.disposalDate), gt(assets.disposalDate, q.date)),
            q.categoryId ? eq(assets.categoryId, q.categoryId) : undefined,
            q.status ? eq(assets.status, q.status) : undefined,
          ),
        )
        .orderBy(asc(assets.code));

      // Огнооны эцэс хүртэл дууссан сарууд: date сарын сүүлийн өдөр бол тэр сар орно, үгүй бол өмнөх сар хүртэл
      const dateIdx = dateIndex(q.date);
      const maxYm = isMonthEnd(q.date) ? dateIdx : dateIdx - 1;
      const sums = await postedSums(tx, companyId, { maxYm });

      const tot = { cost: new Decimal(0), acc: new Decimal(0), nbv: new Decimal(0), tax: new Decimal(0), taxNbv: new Decimal(0) };
      const out = rows.map(({ a, categoryName }) => {
        const opening = a.openingPeriod && ymIndex(a.openingPeriod) <= dateIdx;
        const s = sums.get(a.id);
        const cost = new Decimal(a.cost);
        const acc = new Decimal(opening ? a.openingAccumulatedDepreciation : 0).plus(s?.dep ?? 0);
        const tax = new Decimal(opening ? a.openingTaxAccumulatedDepreciation : 0).plus(s?.tax ?? 0);
        tot.cost = tot.cost.plus(cost);
        tot.acc = tot.acc.plus(acc);
        tot.nbv = tot.nbv.plus(cost.minus(acc));
        tot.tax = tot.tax.plus(tax);
        tot.taxNbv = tot.taxNbv.plus(cost.minus(tax));
        return {
          assetId: a.id,
          code: a.code,
          name: a.name,
          categoryName,
          status: a.status,
          inServiceDate: a.inServiceDate,
          cost: money(cost),
          accumulatedDepreciation: money(acc),
          netBookValue: money(cost.minus(acc)),
          taxAccumulatedDepreciation: money(tax),
          taxNetBookValue: money(cost.minus(tax)),
        };
      });
      return {
        date: q.date,
        rows: out,
        totals: {
          cost: money(tot.cost),
          accumulatedDepreciation: money(tot.acc),
          netBookValue: money(tot.nbv),
          taxAccumulatedDepreciation: money(tot.tax),
          taxNetBookValue: money(tot.taxNbv),
        },
      };
    });
  }
}
