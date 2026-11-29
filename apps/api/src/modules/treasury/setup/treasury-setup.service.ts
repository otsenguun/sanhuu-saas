import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { LEDGER_INITIALIZED, type LedgerInitializedEvent } from '../../../common/events';
import { DbService } from '../../../db/db.service';
import { accounts, cashBankAccounts, transactionTemplates } from '../../../db/schema';
import { DEFAULT_CASH_BANK_ACCOUNTS, STANDARD_TEMPLATES } from '../domain/standard-setup';

export interface TreasurySetupResult {
  accountsCreated: number;
  templatesCreated: number;
}

/**
 * Ledger-ийн дансны төлөвлөгөө үүссэний дараа (LEDGER_INITIALIZED) анхдагч "Касс", "Харилцах" болон
 * стандарт гүйлгээний загваруудыг үүсгэнэ. Idempotent: (компани, ЕД данс) болон (компани, загварын код)-оор
 * давхардлыг алгасна. Шаардлагатай ЕД данс байхгүй / бүлэг / идэвхгүй бол тухайн зүйлийг алгасаж анхааруулна.
 */
@Injectable()
export class TreasurySetupService {
  private readonly logger = new Logger(TreasurySetupService.name);

  constructor(private readonly dbs: DbService) {}

  /** Алдааг нуухгүй — ledger-ийн emitAsync → platform хүртэл дамжина */
  @OnEvent(LEDGER_INITIALIZED, { promisify: true, suppressErrors: false })
  async handleLedgerInitialized(event: LedgerInitializedEvent): Promise<TreasurySetupResult> {
    const result = await this.setupCompany(event.companyId);
    this.logger.log(
      `Treasury setup for company ${event.companyId}: ${result.accountsCreated} cash/bank accounts, ${result.templatesCreated} templates`,
    );
    return result;
  }

  setupCompany(companyId: string): Promise<TreasurySetupResult> {
    const codes = [
      ...new Set([
        ...DEFAULT_CASH_BANK_ACCOUNTS.map((a) => a.accountCode),
        ...STANDARD_TEMPLATES.map((t) => t.counterAccountCode),
      ]),
    ];

    return this.dbs.withTenant(companyId, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`treasury.setup:${companyId}`}))`);

      const rows = await tx
        .select({ id: accounts.id, code: accounts.code, type: accounts.type, isGroup: accounts.isGroup, isActive: accounts.isActive })
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), inArray(accounts.code, codes)));
      const byCode = new Map(rows.map((r) => [r.code, r]));
      const usable = (code: string) => {
        const a = byCode.get(code);
        if (!a || a.isGroup || !a.isActive) {
          this.logger.warn(`Treasury setup for company ${companyId}: account ${code} missing/group/inactive — skipped`);
          return undefined;
        }
        return a;
      };

      const cashValues = DEFAULT_CASH_BANK_ACCOUNTS.flatMap((d) => {
        const a = usable(d.accountCode);
        return a && a.type === 'asset' ? [{ companyId, kind: d.kind, name: d.name, accountId: a.id }] : [];
      });
      const insertedAccounts = cashValues.length
        ? await tx
            .insert(cashBankAccounts)
            .values(cashValues)
            .onConflictDoNothing({ target: [cashBankAccounts.companyId, cashBankAccounts.accountId] })
            .returning({ id: cashBankAccounts.id })
        : [];

      const cashAccountIds = new Set(
        (
          await tx
            .select({ accountId: cashBankAccounts.accountId })
            .from(cashBankAccounts)
            .where(eq(cashBankAccounts.companyId, companyId))
        ).map((r) => r.accountId),
      );
      const templateValues = STANDARD_TEMPLATES.flatMap((t) => {
        const a = usable(t.counterAccountCode);
        if (!a || cashAccountIds.has(a.id)) return [];
        return [
          {
            companyId,
            code: t.code,
            name: t.name,
            direction: t.direction,
            counterAccountId: a.id,
            requiresPartner: t.requiresPartner,
          },
        ];
      });
      const insertedTemplates = templateValues.length
        ? await tx
            .insert(transactionTemplates)
            .values(templateValues)
            .onConflictDoNothing({ target: [transactionTemplates.companyId, transactionTemplates.code] })
            .returning({ id: transactionTemplates.id })
        : [];

      return { accountsCreated: insertedAccounts.length, templatesCreated: insertedTemplates.length };
    });
  }
}
