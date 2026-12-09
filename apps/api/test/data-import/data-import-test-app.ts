import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { sql } from 'drizzle-orm';
import { DataImportModule } from '../../src/modules/data-import/data-import.module';
import { EntitlementModule } from '../../src/modules/billing/entitlement.service';
import { ModuleEntitlementGuard } from '../../src/modules/billing/module-entitlement.guard';
import { createLedgerTestApp, destroyLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/**
 * Data-import e2e (DB: sanhuu_data_import_test — бүх migration хэрэглэгдсэн (drizzle migrate), db:setup хийгдсэн).
 * DataImportModule нь partners/inventory/payroll/fixed-assets/statements модулиудыг авчирна; EntitlementModule —
 * багцын (module-not-in-plan) шалгалтын глобал guard.
 */
/** Жинхэнэ ModuleEntitlementGuard-ийг (APP_GUARD) PlatformModule-гүйгээр холбоно: @RequiresModule(...) шалгана */
@Module({ providers: [{ provide: APP_GUARD, useClass: ModuleEntitlementGuard }] })
class EntitlementGuardTestModule {}

export async function createDataImportTestApp(): Promise<LedgerTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_data_import_test';
  return createLedgerTestApp({ imports: [DataImportModule, EntitlementModule, EntitlementGuardTestModule] });
}

export async function destroyDataImportTestApp(ctx: LedgerTestContext | undefined): Promise<void> {
  if (!ctx) return;
  for (const id of ctx.companies) {
    await ctx.db.withTenant(id, async (tx) => {
      for (const t of ['assets', 'categories', 'settings']) {
        await tx.execute(sql.raw(`delete from fixed_assets.${t} where company_id = '${id}'`));
      }
      for (const t of ['employees', 'org_units', 'settings']) {
        await tx.execute(sql.raw(`delete from payroll.${t} where company_id = '${id}'`));
      }
      await tx.execute(sql.raw(`delete from partners.partner_code_sequences where company_id = '${id}'`));
      for (const t of ['stock_balances', 'movements', 'settings', 'items', 'warehouses']) {
        await tx.execute(sql.raw(`delete from inventory.${t} where company_id = '${id}'`));
      }
    });
  }
  await ctx.db.pool.query('delete from billing.subscriptions where company_id = any($1)', [ctx.companies]);
  await destroyLedgerTestApp(ctx);
}
