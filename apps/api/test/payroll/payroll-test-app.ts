import { sql } from 'drizzle-orm';
import { PayrollModule } from '../../src/modules/payroll/payroll.module';
import { createLedgerTestApp, destroyLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/**
 * Payroll e2e (DB: sanhuu_payroll_test — бүх migration хэрэглэгдсэн, push/migrate ХИЙХГҮЙ).
 * Агент A ба B хоёулаа ашиглана — энэ файлыг өөрчлөхгүй; нэмэлт helper-ийг өөрийн spec-дээ бичнэ.
 * statutory_parameters нь глобал (апп seed хийнэ) — устгахгүй.
 */
export async function createPayrollTestApp(): Promise<LedgerTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_payroll_test';
  return createLedgerTestApp({ imports: [PayrollModule] });
}

export async function destroyPayrollTestApp(ctx: LedgerTestContext | undefined): Promise<void> {
  if (!ctx) return;
  for (const id of ctx.companies) {
    await ctx.db.withTenant(id, async (tx) => {
      for (const t of ['advance_lines', 'advances', 'run_lines', 'runs', 'employees', 'org_units', 'settings']) {
        await tx.execute(sql.raw(`delete from payroll.${t} where company_id = '${id}'`));
      }
    });
  }
  await destroyLedgerTestApp(ctx);
}
