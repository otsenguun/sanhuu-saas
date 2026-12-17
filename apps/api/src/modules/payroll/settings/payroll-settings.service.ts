import { Injectable } from '@nestjs/common';
import type { PayrollSettings, PayrollSettingsInput } from '@sanhuu/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, payrollSettings } from '../../../db/schema';
import { assertAccounts } from '../../invoicing/invoicing.common';

/** Стандарт дансны кодууд */
export const DEFAULT_PAYROLL_ACCOUNT_CODES = {
  salaryExpenseAccountId: '7301',
  employerNdshExpenseAccountId: '7302',
  salaryPayableAccountId: '3201',
  ndshPayableAccountId: '3202',
  pitPayableAccountId: '3303',
  deductionAccountId: '1701',
  advanceAccountId: '3201',
} as const;
type Key = keyof typeof DEFAULT_PAYROLL_ACCOUNT_CODES;

export type PayrollSettingsRow = typeof payrollSettings.$inferSelect;

/**
 * Тохиргооны мөр — ТОГТМОЛ interface: ensure(tx, companyId) байхгүй бол стандарт кодоор үүсгэнэ (idempotent).
 * DTO / PUT-ийг агент A энэ class-д нэмнэ.
 */
@Injectable()
export class PayrollSettingsService {
  constructor(private readonly dbs: DbService) {}

  get(companyId: string): Promise<PayrollSettings> {
    return this.dbs.withTenant(companyId, async (tx) => this.toDto(tx, companyId, await this.ensure(tx, companyId)));
  }

  update(companyId: string, input: PayrollSettingsInput): Promise<PayrollSettings> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await assertAccounts(tx, companyId, [
        { accountId: input.salaryExpenseAccountId, label: 'Цалингийн зардлын данс', types: ['expense'] },
        { accountId: input.employerNdshExpenseAccountId, label: 'Ажил олгогчийн НДШ-ийн зардлын данс', types: ['expense'] },
        { accountId: input.salaryPayableAccountId, label: 'Цалингийн өглөгийн данс', types: ['liability'] },
        { accountId: input.ndshPayableAccountId, label: 'НДШ-ийн өглөгийн данс', types: ['liability'] },
        { accountId: input.pitPayableAccountId, label: 'ХХОАТ-ын өглөгийн данс', types: ['liability'] },
        { accountId: input.deductionAccountId, label: 'Суутгалын данс', types: ['asset'] },
        ...(input.advanceAccountId ? [{ accountId: input.advanceAccountId, label: 'Урьдчилгааны данс', types: ['liability' as const, 'asset' as const] }] : []),
      ]);
      await this.ensure(tx, companyId);
      const [row] = await tx
        .update(payrollSettings)
        .set({ ...input, advanceAccountId: input.advanceAccountId ?? undefined, updatedAt: new Date() })
        .where(eq(payrollSettings.companyId, companyId))
        .returning();
      return this.toDto(tx, companyId, row);
    });
  }

  private async toDto(tx: Tx, companyId: string, row: PayrollSettingsRow): Promise<PayrollSettings> {
    const ids = [
      row.salaryExpenseAccountId,
      row.employerNdshExpenseAccountId,
      row.salaryPayableAccountId,
      row.ndshPayableAccountId,
      row.pitPayableAccountId,
      row.deductionAccountId,
      row.advanceAccountId,
    ].filter((x): x is string => !!x);
    const accs = ids.length
      ? await tx
          .select({ id: accounts.id, code: accounts.code, name: accounts.name })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, ids)))
      : [];
    const byId = new Map(accs.map((a) => [a.id, a]));
    const ref = (id: string | null) => (id ? (byId.get(id) ?? null) : null);
    return {
      salaryExpenseAccount: ref(row.salaryExpenseAccountId),
      employerNdshExpenseAccount: ref(row.employerNdshExpenseAccountId),
      salaryPayableAccount: ref(row.salaryPayableAccountId),
      ndshPayableAccount: ref(row.ndshPayableAccountId),
      pitPayableAccount: ref(row.pitPayableAccountId),
      deductionAccount: ref(row.deductionAccountId),
      advanceAccount: ref(row.advanceAccountId),
      accidentRate: String(Number(row.accidentRate)),
    };
  }

  async ensure(tx: Tx, companyId: string): Promise<PayrollSettingsRow> {
    const [existing] = await tx.select().from(payrollSettings).where(eq(payrollSettings.companyId, companyId)).limit(1);
    if (existing) return existing;
    const rows = await tx
      .select({ id: accounts.id, code: accounts.code, isGroup: accounts.isGroup, isActive: accounts.isActive })
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), inArray(accounts.code, Object.values(DEFAULT_PAYROLL_ACCOUNT_CODES))));
    const byCode = new Map(rows.filter((r) => !r.isGroup && r.isActive).map((r) => [r.code, r.id]));
    const values = Object.fromEntries(
      (Object.keys(DEFAULT_PAYROLL_ACCOUNT_CODES) as Key[]).map((k) => [k, byCode.get(DEFAULT_PAYROLL_ACCOUNT_CODES[k]) ?? null]),
    ) as Record<Key, string | null>;
    await tx
      .insert(payrollSettings)
      .values({ companyId, ...values })
      .onConflictDoNothing({ target: payrollSettings.companyId });
    const [row] = await tx.select().from(payrollSettings).where(eq(payrollSettings.companyId, companyId)).limit(1);
    return row;
  }
}
