import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { FiscalPeriod } from '@sanhuu/shared';
import { and, asc, eq, or } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { companies, fiscalPeriods } from '../../../db/schema';
import { buildFiscalYearPeriods } from '../domain/periods';
import { PG_UNIQUE_VIOLATION, pgErrorCode, toPeriodDto } from '../ledger.common';

const periodLabel = (p: { year: number; month: number }) => `${p.year} оны ${p.month}-р сар`;

@Injectable()
export class PeriodsService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string, year?: number): Promise<FiscalPeriod[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(fiscalPeriods)
        .where(
          and(eq(fiscalPeriods.companyId, companyId), year !== undefined ? eq(fiscalPeriods.year, year) : undefined),
        )
        .orderBy(asc(fiscalPeriods.startDate));
      return rows.map(toPeriodDto);
    });
  }

  /**
   * Шинэ тайлант жил: компанийн fiscalYearStartMonth-оос эхлэх 12 сарын үе (`year` = эхний сарын он).
   * Аль нэг сар нь аль хэдийн байвал 409 (хэсэгчлэн үүсгэхгүй).
   */
  async createYear(companyId: string, year: number): Promise<FiscalPeriod[]> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [company] = await tx
          .select({ startMonth: companies.fiscalYearStartMonth })
          .from(companies)
          .where(eq(companies.id, companyId));
        if (!company) throw new NotFoundException('Компани олдсонгүй');

        const specs = buildFiscalYearPeriods(year, company.startMonth);
        const existing = await tx
          .select({ year: fiscalPeriods.year, month: fiscalPeriods.month })
          .from(fiscalPeriods)
          .where(
            and(
              eq(fiscalPeriods.companyId, companyId),
              or(...specs.map((s) => and(eq(fiscalPeriods.year, s.year), eq(fiscalPeriods.month, s.month)))),
            ),
          )
          .orderBy(asc(fiscalPeriods.startDate));
        if (existing.length) {
          throw new ConflictException(`${year} оны тайлант үе аль хэдийн үүссэн байна (${periodLabel(existing[0])})`);
        }

        const rows = await tx
          .insert(fiscalPeriods)
          .values(specs.map((s) => ({ companyId, ...s })))
          .returning();
        return rows.sort((a, b) => (a.startDate < b.startDate ? -1 : 1)).map(toPeriodDto);
      });
    } catch (err) {
      // Зэрэг хүсэлт ижил сарыг үүсгэсэн
      if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) {
        throw new ConflictException(`${year} оны тайлант үе аль хэдийн үүссэн байна`);
      }
      throw err;
    }
  }

  /** Хаасан үед бичилт батлах/сторно хийхийг хориглоно. Батлах үйлдэл үеийг FOR SHARE-ээр түгждэг тул уралдаангүй. */
  close(companyId: string, id: string, userId: string): Promise<FiscalPeriod> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [p] = await tx
        .select()
        .from(fiscalPeriods)
        .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.id, id)))
        .for('update');
      if (!p) throw new NotFoundException('Тайлант үе олдсонгүй');
      if (p.status === 'closed') throw new ConflictException(`${periodLabel(p)} аль хэдийн хаагдсан байна`);
      const [row] = await tx
        .update(fiscalPeriods)
        .set({ status: 'closed', closedAt: new Date(), closedBy: userId })
        .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.id, id)))
        .returning();
      return toPeriodDto(row);
    });
  }

  reopen(companyId: string, id: string): Promise<FiscalPeriod> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [p] = await tx
        .select()
        .from(fiscalPeriods)
        .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.id, id)))
        .for('update');
      if (!p) throw new NotFoundException('Тайлант үе олдсонгүй');
      if (p.status === 'open') throw new ConflictException(`${periodLabel(p)} нээлттэй байна`);
      const [row] = await tx
        .update(fiscalPeriods)
        .set({ status: 'open', closedAt: null, closedBy: null })
        .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.id, id)))
        .returning();
      return toPeriodDto(row);
    });
  }
}
