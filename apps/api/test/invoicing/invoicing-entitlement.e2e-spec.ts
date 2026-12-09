import { MODULE_NOT_IN_PLAN } from '@sanhuu/shared';
import { sql } from 'drizzle-orm';
import { EntitlementModule } from '../../src/modules/billing/entitlement.service';
import { TreasuryModule } from '../../src/modules/treasury/treasury.module';
import { InvoicingModule } from '../../src/modules/invoicing/invoicing.module';
import { insertItem, insertWarehouse } from '../inventory/inventory-test-app';
import { accountIds, type Client, client, createCompany, createLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createPartyPartner, destroyInvoicingTestApp, setCompanyVatPayer } from './invoicing-test-app';

jest.setTimeout(90_000);

/** Нэхэмжлэхийн бараатай мөр → `inventory` модуль шаардлагатай (багц: starter → 403) */
describe('Invoicing: inventory модулийн эрх (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyId: string;
  let A: Client;
  let partner: string;
  let wh: string;
  let item: string;
  let acc: (code: string) => string;
  const planIds: string[] = [];

  const line = (itemId: string | null, kind = 'purchase') => ({
    description: 'Мөр',
    accountId: acc(kind === 'sales' ? '6101' : '7303'),
    itemId,
    quantity: '1',
    unitPrice: '100.00',
    vatTreatment: 'standard',
  });
  const body = (itemId: string | null, kind = 'purchase') => ({
    partnerId: partner,
    date: '2026-03-01',
    ...(itemId ? { warehouseId: wh } : {}),
    lines: [line(itemId, kind)],
  });
  const setPlan = async (code: string) => {
    await ctx.db.pool.query(
      `insert into billing.subscriptions (company_id, plan_id, status, current_period_end)
       select $1, id, 'active', now() + interval '30 days' from billing.plans where code = $2
       on conflict (company_id) do update set plan_id = excluded.plan_id`,
      [companyId, code],
    );
  };

  beforeAll(async () => {
    process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_invoicing_test';
    ctx = await createLedgerTestApp({ imports: [TreasuryModule, InvoicingModule, EntitlementModule] });
    for (const [code, modules] of [
      ['starter', ['ledger', 'treasury', 'partners', 'ebarimt', 'reports']],
      ['business', ['ledger', 'treasury', 'partners', 'ebarimt', 'reports', 'inventory']],
    ] as const) {
      const r = await ctx.db.pool.query(
        `insert into billing.plans (code, name, monthly_price, yearly_price, modules) values ($1, $1, 0, 0, $2)
         on conflict (code) do nothing returning id`,
        [code, modules],
      );
      if (r.rows[0]) planIds.push(r.rows[0].id);
    }
    companyId = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Эрх ХХК' });
    await setCompanyVatPayer(ctx, companyId, true);
    A = client(ctx, companyId);
    acc = await accountIds(A);
    partner = await createPartyPartner(ctx, companyId, { name: 'Харилцагч', customer: true, supplier: true });
    wh = await insertWarehouse(ctx, companyId, 'W1');
    item = await insertItem(ctx, companyId, { code: 'ЭРХ-1' });
  });

  afterAll(async () => {
    if (!ctx) return;
    await ctx.db.pool.query(`delete from billing.subscriptions where company_id = any($1)`, [ctx.companies]);
    if (planIds.length) await ctx.db.pool.query(`delete from billing.plans where id = any($1)`, [planIds]);
    for (const id of ctx.companies) {
      await ctx.db.withTenant(id, async (tx) => {
        await tx.execute(sql`delete from invoicing.invoices where company_id = ${id}`);
        for (const t of ['document_sequences', 'settings', 'items', 'warehouses']) {
          await tx.execute(sql.raw(`delete from inventory.${t} where company_id = '${id}'`));
        }
      });
    }
    await destroyInvoicingTestApp(ctx);
  });

  it('starter: бараатай нэхэмжлэх үүсгэх 403, барааггүй OK', async () => {
    await setPlan('starter');
    for (const kind of ['sales', 'purchase']) {
      const res = await A.post(`/invoicing/${kind}-invoices`, body(item, kind)).expect(403);
      expect(res.body.error).toBe(MODULE_NOT_IN_PLAN);
      await A.post(`/invoicing/${kind}-invoices`, body(null, kind)).expect(201);
    }
  });

  it('business: бараатай мөр зөвшөөрнө; багц буурвал ноорог засах/батлах 403', async () => {
    await setPlan('business');
    const d = (await A.post('/invoicing/purchase-invoices', body(item)).expect(201)).body;
    await setPlan('starter');
    expect((await A.put(`/invoicing/purchase-invoices/${d.id}`, body(item)).expect(403)).body.error).toBe(MODULE_NOT_IN_PLAN);
    expect((await A.post(`/invoicing/purchase-invoices/${d.id}/post`).expect(403)).body.error).toBe(MODULE_NOT_IN_PLAN);
  });
});
