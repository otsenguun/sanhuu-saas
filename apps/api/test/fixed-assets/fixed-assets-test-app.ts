import { sql } from 'drizzle-orm';
import { FixedAssetsModule } from '../../src/modules/fixed-assets/fixed-assets.module';
import { createLedgerTestApp, destroyLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/**
 * Fixed assets e2e (DB: sanhuu_fixed_assets_test — бүх migration хэрэглэгдсэн, push/migrate ХИЙХГҮЙ).
 * Агент A ба B хоёулаа ашиглана — энэ файлыг өөрчлөхгүй; нэмэлт helper-ийг өөрийн spec-дээ бичнэ.
 */
export async function createFixedAssetsTestApp(): Promise<LedgerTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_fixed_assets_test';
  return createLedgerTestApp({ imports: [FixedAssetsModule] });
}

export async function destroyFixedAssetsTestApp(ctx: LedgerTestContext | undefined): Promise<void> {
  if (!ctx) return;
  for (const id of ctx.companies) {
    await ctx.db.withTenant(id, async (tx) => {
      for (const t of ['depreciation_lines', 'depreciation_runs', 'assets', 'categories', 'settings']) {
        await tx.execute(sql.raw(`delete from fixed_assets.${t} where company_id = '${id}'`));
      }
    });
  }
  await destroyLedgerTestApp(ctx);
}
