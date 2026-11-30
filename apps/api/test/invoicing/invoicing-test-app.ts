import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { InvoicingModule } from '../../src/modules/invoicing/invoicing.module';
import { TreasuryModule } from '../../src/modules/treasury/treasury.module';
import { createLedgerTestApp, destroyLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/**
 * Invoicing e2e суурь: ledger-ийн test harness (хуурамч guard, компани үүсгэх) + Treasury + Invoicing модуль,
 * өөрийн `sanhuu_invoicing_test` DB (RLS идэвхтэй sanhuu_app role). Override: TEST_DATABASE_URL.
 * Хоосон DB-г бэлдэх (apps/api-аас): DATABASE_ADMIN_URL=postgres://postgres:...@localhost:5432/sanhuu_invoicing_test
 *   npx drizzle-kit push --force && node scripts/db-setup.mjs
 */
export async function createInvoicingTestApp(): Promise<LedgerTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_invoicing_test';
  return createLedgerTestApp({ imports: [TreasuryModule, InvoicingModule] });
}

/** Invoicing-ийн мөрүүдийг (FK дарааллаар) устгаад ledger harness-ийн цэвэрлэгээг дуудна */
export async function destroyInvoicingTestApp(ctx: LedgerTestContext | undefined): Promise<void> {
  if (!ctx) return;
  for (const id of ctx.companies) {
    await ctx.db.withTenant(id, async (tx) => {
      await tx.execute(sql`delete from invoicing.payment_allocations where company_id = ${id}`);
      await tx.execute(sql`delete from invoicing.invoices where company_id = ${id}`);
      await tx.execute(sql`delete from invoicing.invoice_number_sequences where company_id = ${id}`);
      await tx.execute(sql`delete from invoicing.invoicing_settings where company_id = ${id}`);
    });
  }
  await destroyLedgerTestApp(ctx);
}

export async function setCompanyVatPayer(ctx: LedgerTestContext, companyId: string, value: boolean): Promise<void> {
  await ctx.db.db.execute(sql`update platform.companies set is_vat_payer = ${value} where id = ${companyId}`);
}

/** Харилцагч шууд DB-д (худалдан авагч/нийлүүлэгчийн тэмдэгтэй) */
export async function createPartyPartner(
  ctx: LedgerTestContext,
  companyId: string,
  opts: { name: string; regNo?: string | null; customer?: boolean; supplier?: boolean; vatPayer?: boolean },
): Promise<string> {
  const id = randomUUID();
  await ctx.db.withTenant(companyId, (tx) =>
    tx.execute(sql`insert into partners.partners
      (id, company_id, code, type, name, registration_number, is_vat_payer, is_customer, is_supplier)
      values (${id}, ${companyId}, ${`Т-${id.slice(0, 8)}`}, 'organization', ${opts.name}, ${opts.regNo ?? null},
              ${opts.vatPayer ?? true}, ${opts.customer ?? true}, ${opts.supplier ?? false})`),
  );
  return id;
}

export async function setPartnerActive(ctx: LedgerTestContext, companyId: string, partnerId: string, active: boolean): Promise<void> {
  await ctx.db.withTenant(companyId, (tx) =>
    tx.execute(sql`update partners.partners set is_active = ${active} where company_id = ${companyId} and id = ${partnerId}`),
  );
}
