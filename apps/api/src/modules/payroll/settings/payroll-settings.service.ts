import { Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../db/db.service';
import { accounts, payrollSettings } from '../../../db/schema';

/** Стандарт дансны кодууд */
export const DEFAULT_PAYROLL_ACCOUNT_CODES = {
  salaryExpenseAccountId: '7301',
  employerNdshExpenseAccountId: '7302',
  salaryPayableAccountId: '3201',
  ndshPayableAccountId: '3202',
  pitPayableAccountId: '3303',
  deductionAccountId: '1701',
} as const;
type Key = keyof typeof DEFAULT_PAYROLL_ACCOUNT_CODES;

export type PayrollSettingsRow = typeof payrollSettings.$inferSelect;

/**
 * Тохиргооны мөр — ТОГТМОЛ interface: ensure(tx, companyId) байхгүй бол стандарт кодоор үүсгэнэ (idempotent).
 * DTO / PUT-ийг агент A энэ class-д нэмнэ.
 */
@Injectable()
export class PayrollSettingsService {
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
