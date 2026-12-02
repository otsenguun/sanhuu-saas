import { sql } from 'drizzle-orm';
import { InventoryModule } from '../../src/modules/inventory/inventory.module';
import { createLedgerTestApp, destroyLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/**
 * Inventory e2e (DB: sanhuu_inventory_test — бүх migration хэрэглэгдсэн, push/migrate ХИЙХГҮЙ).
 * Агент A ба B хоёулаа ашиглана. Нэмэлт helper хэрэгтэй бол өөрийн spec файлдаа бичнэ (энэ файлыг өөрчлөхгүй).
 */
export async function createInventoryTestApp(): Promise<LedgerTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_inventory_test';
  return createLedgerTestApp({ imports: [InventoryModule] });
}

export async function destroyInventoryTestApp(ctx: LedgerTestContext | undefined): Promise<void> {
  if (!ctx) return;
  for (const id of ctx.companies) {
    await ctx.db.withTenant(id, async (tx) => {
      for (const t of [
        'layer_consumptions',
        'cost_layers',
        'movements',
        'stock_balances',
        'document_lines',
        'documents',
        'document_sequences',
        'settings',
        'items',
        'warehouses',
      ]) {
        await tx.execute(sql.raw(`delete from inventory.${t} where company_id = '${id}'`));
      }
    });
  }
  await destroyLedgerTestApp(ctx);
}

/** Endpoint-оос хамааралгүйгээр (SQL) бараа үүсгэнэ */
export async function insertItem(
  ctx: LedgerTestContext,
  companyId: string,
  opts: { code: string; name?: string; unit?: string },
): Promise<string> {
  return ctx.db.withTenant(companyId, async (tx) => {
    const r = await tx.execute<{ id: string }>(
      sql`insert into inventory.items (company_id, code, name, unit) values (${companyId}, ${opts.code}, ${opts.name ?? opts.code}, ${opts.unit ?? 'ш'}) returning id`,
    );
    return r.rows[0].id;
  });
}

/** Endpoint-оос хамааралгүйгээр (SQL) агуулах үүсгэнэ */
export async function insertWarehouse(ctx: LedgerTestContext, companyId: string, code: string, name = `Агуулах ${code}`): Promise<string> {
  return ctx.db.withTenant(companyId, async (tx) => {
    const r = await tx.execute<{ id: string }>(
      sql`insert into inventory.warehouses (company_id, code, name) values (${companyId}, ${code}, ${name}) returning id`,
    );
    return r.rows[0].id;
  });
}
