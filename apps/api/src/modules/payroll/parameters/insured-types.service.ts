import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { InsuredType } from '@sanhuu/shared';
import { asc, eq, lte } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { insuredTypes } from '../../../db/schema';
import { INSURED_TYPE_SEEDS, INSURED_TYPES_EFFECTIVE_FROM, INSURED_TYPES_SOURCE } from './insured-types.seed';

type Row = typeof insuredTypes.$inferSelect;
const rate = (v: string | number): string => String(Number(v));

export const toInsuredType = (r: Row): InsuredType => ({
  code: r.code,
  name: r.name,
  base: r.base as InsuredType['base'],
  rates: {
    pension: { employer: rate(r.pensionEmployer), employee: rate(r.pensionEmployee) },
    benefit: { employer: rate(r.benefitEmployer), employee: rate(r.benefitEmployee) },
    unemployment: { employer: rate(r.unemploymentEmployer), employee: rate(r.unemploymentEmployee) },
    health: { employer: rate(r.healthEmployer), employee: rate(r.healthEmployee) },
  },
  accident: r.accident,
  effectiveFrom: r.effectiveFrom,
});

/** Даатгуулагчийн төрөл (глобал, огноотой). Апп эхлэхэд seed (idempotent). */
@Injectable()
export class InsuredTypesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(InsuredTypesService.name);
  private seeded: Promise<void> | null = null;

  constructor(private readonly dbs: DbService) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.ensureSeeded();
    } catch (err) {
      this.logger.error(`Insured types seed failed: ${(err as Error)?.message ?? err}`);
    }
  }

  ensureSeeded(): Promise<void> {
    this.seeded ??= this.dbs.db
      .insert(insuredTypes)
      .values(
        INSURED_TYPE_SEEDS.map((s) => ({
          code: s.code,
          effectiveFrom: INSURED_TYPES_EFFECTIVE_FROM,
          name: s.name,
          base: s.base,
          pensionEmployer: s.pension[0],
          pensionEmployee: s.pension[1],
          benefitEmployer: s.benefit[0],
          benefitEmployee: s.benefit[1],
          unemploymentEmployer: s.unemployment[0],
          unemploymentEmployee: s.unemployment[1],
          healthEmployer: s.health[0],
          healthEmployee: s.health[1],
          accident: s.accident,
          source: INSURED_TYPES_SOURCE,
        })),
      )
      .onConflictDoNothing({ target: [insuredTypes.code, insuredTypes.effectiveFrom] })
      .then(() => undefined)
      .catch((err: unknown) => {
        this.seeded = null;
        throw err;
      });
    return this.seeded;
  }

  /** Код бүрт date-д хүчинтэй сүүлийн мөр */
  async listForDate(date: string, tx?: Tx): Promise<InsuredType[]> {
    await this.ensureSeeded();
    const rows = await (tx ?? this.dbs.db)
      .select()
      .from(insuredTypes)
      .where(lte(insuredTypes.effectiveFrom, date))
      .orderBy(asc(insuredTypes.code), asc(insuredTypes.effectiveFrom));
    const latest = new Map<string, Row>();
    for (const r of rows) latest.set(r.code, r);
    return [...latest.values()].map(toInsuredType);
  }

  /** Кодыг date-д хүчинтэй мөрөөр шийднэ; байхгүй бол null */
  async resolve(code: string, date: string, tx?: Tx): Promise<InsuredType | null> {
    return (await this.listForDate(date, tx)).find((t) => t.code === code) ?? null;
  }

  /** Код (ямар ч хүчинтэй огноотой мөр) байгаа эсэх; одоогийн нэрийг буцаана */
  async exists(code: string, tx?: Tx): Promise<boolean> {
    await this.ensureSeeded();
    const [r] = await (tx ?? this.dbs.db).select({ id: insuredTypes.id }).from(insuredTypes).where(eq(insuredTypes.code, code)).limit(1);
    return !!r;
  }
}
