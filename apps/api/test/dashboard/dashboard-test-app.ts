import { DashboardModule } from '../../src/modules/dashboard/dashboard.module';
import { EntitlementModule } from '../../src/modules/billing/entitlement.service';
import { InvoicingModule } from '../../src/modules/invoicing/invoicing.module';
import { TreasuryModule } from '../../src/modules/treasury/treasury.module';
import { createLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/** Dashboard e2e: invoicing test DB (`sanhuu_invoicing_test`) + Treasury + Invoicing + Dashboard модуль */
export async function createDashboardTestApp(): Promise<LedgerTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_invoicing_test';
  return createLedgerTestApp({ imports: [TreasuryModule, InvoicingModule, DashboardModule, EntitlementModule] });
}
