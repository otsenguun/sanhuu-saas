import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { BillingPlan } from '@sanhuu/shared';
import { asc, eq } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { plans } from '../../db/schema';
import { type PlanRow, toPlanDto } from './billing.common';
import { PLAN_SEEDS } from './domain/plans.seed';

/** Багцууд (глобал). Апп эхлэхэд seed хийнэ (idempotent, байгаа мөрийг дарж бичихгүй). */
@Injectable()
export class PlansService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PlansService.name);
  private seeded: Promise<void> | null = null;

  constructor(private readonly dbs: DbService) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.ensureSeeded();
    } catch (err) {
      // billing хүснэгт үүсээгүй (migration хийгээгүй) үед апп бүхэлдээ унахгүй — дараагийн дуудлагад дахин оролдоно
      this.logger.error(`Plan seed failed: ${(err as Error)?.message ?? err}`);
    }
  }

  ensureSeeded(): Promise<void> {
    this.seeded ??= this.seed().catch((err: unknown) => {
      this.seeded = null;
      throw err;
    });
    return this.seeded;
  }

  async listActive(): Promise<BillingPlan[]> {
    await this.ensureSeeded();
    const rows = await this.dbs.db
      .select()
      .from(plans)
      .where(eq(plans.isActive, true))
      .orderBy(asc(plans.sortOrder), asc(plans.code));
    return rows.map(toPlanDto);
  }

  async findByCode(code: string, tx?: Tx): Promise<PlanRow | null> {
    await this.ensureSeeded();
    const [row] = await (tx ?? this.dbs.db).select().from(plans).where(eq(plans.code, code)).limit(1);
    return row ?? null;
  }

  private async seed(): Promise<void> {
    await this.dbs.db
      .insert(plans)
      .values(
        PLAN_SEEDS.map((p) => ({
          code: p.code,
          name: p.name,
          description: p.description,
          monthlyPrice: p.monthlyPrice,
          yearlyPrice: p.yearlyPrice,
          maxUsers: p.maxUsers,
          maxCompanies: p.maxCompanies,
          modules: p.modules,
          sortOrder: p.sortOrder,
        })),
      )
      .onConflictDoNothing({ target: plans.code });
  }
}
