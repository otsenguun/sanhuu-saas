import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { count, eq, sql } from 'drizzle-orm';
import {
  COMPANY_CREATED,
  type CompanyCreatedEvent,
  LEDGER_INITIALIZED,
  type LedgerInitializedEvent,
} from '../../../common/events';
import { DbService } from '../../../db/db.service';
import { accounts, fiscalPeriods } from '../../../db/schema';
import { resolveChart, type ResolvedSeedAccount } from '../domain/chart';
import { buildFiscalYearPeriods } from '../domain/periods';
import chartSeed from '../seed/mn-chart-of-accounts.json';

let standardChart: ResolvedSeedAccount[] | undefined;

/** Монгол стандарт дансны төлөвлөгөө (seed JSON-оос шалгаж уншсан, cache-тэй) */
export function getStandardChart(): ResolvedSeedAccount[] {
  standardChart ??= resolveChart(chartSeed);
  return standardChart;
}

export interface LedgerSetupResult {
  accountsCreated: number;
  periodsCreated: number;
}

/**
 * Шинэ компанид ledger-ийн анхны өгөгдөл үүсгэнэ: стандарт дансны төлөвлөгөө + 12 сарын тайлант үе.
 * Idempotent: дахин дуудахад дансыг (компанид данс байвал) болон байгаа үеийг дахин үүсгэхгүй.
 */
@Injectable()
export class LedgerSetupService {
  private readonly logger = new Logger(LedgerSetupService.name);

  constructor(
    private readonly dbs: DbService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Platform `await emitAsync(COMPANY_CREATED, ...)` — компанийн мөр COMMIT хийгдсэний ДАРАА emit хийнэ
   * (энэ listener тусдаа transaction/холболтоор ажилладаг тул commit хийгдээгүй мөр харагдахгүй).
   * Алдааг нуухгүй (suppressErrors: false) — emitAsync reject болж platform 500 буцаана; дахин дуудахад idempotent.
   * Дууссаны дараа (ledger-ийн transaction COMMIT болсон) LEDGER_INITIALIZED-ийг await emitAsync — treasury г.м.
   * сонсогчид стандарт өгөгдлөө үүсгэнэ; тэдний алдаа ч мөн дээш дамжина.
   */
  @OnEvent(COMPANY_CREATED, { promisify: true, suppressErrors: false })
  async handleCompanyCreated(event: CompanyCreatedEvent): Promise<LedgerSetupResult> {
    const result = await this.setupCompany(event.companyId, event.startYear, event.fiscalYearStartMonth);
    this.logger.log(
      `Ledger setup for company ${event.companyId}: ${result.accountsCreated} accounts, ${result.periodsCreated} periods`,
    );
    const initialized: LedgerInitializedEvent = { companyId: event.companyId, createdByUserId: event.createdByUserId };
    await this.events.emitAsync(LEDGER_INITIALIZED, initialized);
    return result;
  }

  async setupCompany(companyId: string, startYear: number, fiscalYearStartMonth: number): Promise<LedgerSetupResult> {
    const periods = buildFiscalYearPeriods(startYear, fiscalYearStartMonth);
    const chart = getStandardChart();

    return this.dbs.withTenant(companyId, async (tx) => {
      // Нэг компанийн setup зэрэг ажиллахаас сэргийлнэ
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ledger.setup:${companyId}`}))`);

      let accountsCreated = 0;
      const [{ n }] = await tx.select({ n: count() }).from(accounts).where(eq(accounts.companyId, companyId));
      if (n === 0) {
        const idByCode = new Map(chart.map((a) => [a.code, randomUUID()] as const));
        await tx.insert(accounts).values(
          chart.map((a) => ({
            id: idByCode.get(a.code)!,
            companyId,
            code: a.code,
            name: a.name,
            type: a.type,
            normalBalance: a.normalBalance,
            parentId: a.parentCode ? idByCode.get(a.parentCode)! : null,
            isGroup: a.isGroup,
            statementLine: a.statementLine,
            partnerLedger: a.partnerLedger,
          })),
        );
        accountsCreated = chart.length;
      }

      const inserted = await tx
        .insert(fiscalPeriods)
        .values(periods.map((p) => ({ companyId, ...p })))
        .onConflictDoNothing({ target: [fiscalPeriods.companyId, fiscalPeriods.year, fiscalPeriods.month] })
        .returning({ id: fiscalPeriods.id });

      return { accountsCreated, periodsCreated: inserted.length };
    });
  }
}
