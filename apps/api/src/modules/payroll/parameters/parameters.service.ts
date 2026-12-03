import { Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import type { PayrollParameters, PitBracket, PitCreditBracket } from '@sanhuu/shared';
import { desc, lte } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { statutoryParameters } from '../../../db/schema';
import { STATUTORY_PARAMETER_SEEDS } from './parameters.seed';

type Row = typeof statutoryParameters.$inferSelect;

const toDto = (r: Row): PayrollParameters => ({
  effectiveFrom: r.effectiveFrom,
  minimumWage: r.minimumWage,
  ndshCeilingMultiplier: r.ndshCeilingMultiplier,
  employeeNdshRate: String(Number(r.employeeNdshRate)),
  employerNdshRate: String(Number(r.employerNdshRate)),
  pitBrackets: r.pitBrackets as PitBracket[],
  pitCredits: r.pitCredits as PitCreditBracket[],
  unverified: r.unverified,
  note: r.note,
});

/**
 * Хуулийн үзүүлэлт — ТОГТМОЛ interface (агент A, B ашиглана):
 *   forDate(date, tx?) — тухайн огноонд хүчинтэй мөр (effective_from <= date хамгийн сүүлийн); байхгүй бол 404.
 * Апп эхлэхэд seed (idempotent, байгаа мөрийг өөрчлөхгүй).
 */
@Injectable()
export class PayrollParametersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PayrollParametersService.name);
  private seeded: Promise<void> | null = null;

  constructor(private readonly dbs: DbService) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.ensureSeeded();
    } catch (err) {
      this.logger.error(`Payroll parameter seed failed: ${(err as Error)?.message ?? err}`);
    }
  }

  ensureSeeded(): Promise<void> {
    this.seeded ??= this.dbs.db
      .insert(statutoryParameters)
      .values(STATUTORY_PARAMETER_SEEDS)
      .onConflictDoNothing({ target: statutoryParameters.effectiveFrom })
      .then(() => undefined)
      .catch((err: unknown) => {
        this.seeded = null;
        throw err;
      });
    return this.seeded;
  }

  async forDate(date: string, tx?: Tx): Promise<PayrollParameters> {
    await this.ensureSeeded();
    const [row] = await (tx ?? this.dbs.db)
      .select()
      .from(statutoryParameters)
      .where(lte(statutoryParameters.effectiveFrom, date))
      .orderBy(desc(statutoryParameters.effectiveFrom))
      .limit(1);
    if (!row) throw new NotFoundException(`${date}-нд хүчинтэй цалингийн хуулийн үзүүлэлт бүртгэгдээгүй байна`);
    return toDto(row);
  }
}
