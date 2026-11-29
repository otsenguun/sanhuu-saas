import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { FiscalPeriod } from '@sanhuu/shared';
import { and, asc, eq } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { fiscalPeriods } from '../../../db/schema';
import { toPeriodDto } from '../ledger.common';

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
