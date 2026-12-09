import { MODULE_NOT_IN_PLAN, moduleNotInPlanMessage, SUBSCRIPTION_READ_ONLY_MESSAGE, type SubscriptionInfo } from '@sanhuu/shared';
import {
  api,
  type BillingTestContext,
  createBillingTestApp,
  createCompany,
  destroyBillingTestApp,
  insertCompanyWithoutSubscription,
  patchSubscription,
  registerUser,
  type TestUser,
} from './billing-test-app';

jest.setTimeout(60_000);

describe('Billing: модулийн эрх (entitlement) (e2e)', () => {
  let ctx: BillingTestContext;
  let owner: TestUser;
  let outsider: TestUser;
  let companyId: string;

  const setPlan = (id: string, code: string) =>
    ctx.db.pool.query(
      `update billing.subscriptions set plan_id = (select id from billing.plans where code = $2) where company_id = $1`,
      [id, code],
    );

  beforeAll(async () => {
    ctx = await createBillingTestApp();
    owner = await registerUser(ctx, 'ent-owner');
    outsider = await registerUser(ctx, 'ent-out');
    companyId = await createCompany(ctx, owner);
  });
  afterAll(() => destroyBillingTestApp(ctx));

  const probes = [
    ['inventory', '/inventory-probe'],
    ['fixed_assets', '/fixed-assets-probe'],
    ['payroll', '/payroll-probe'],
  ] as const;

  it('trial (business plan): бүх модуль нээлттэй, modules буцна', async () => {
    for (const [, path] of probes) await api(ctx, owner, companyId).post(path).expect(201);
    const info = (await api(ctx, owner, companyId).get('/billing/subscription').expect(200)).body as SubscriptionInfo;
    expect(info.modules).toEqual(expect.arrayContaining(['inventory', 'fixed_assets', 'payroll', 'ledger']));
  });

  it('starter: бичих 403 MODULE_NOT_IN_PLAN, унших 200', async () => {
    await setPlan(companyId, 'starter');
    for (const [code, path] of probes) {
      const res = await api(ctx, owner, companyId).post(path).expect(403);
      expect(res.body).toEqual({ statusCode: 403, message: moduleNotInPlanMessage(code), error: MODULE_NOT_IN_PLAN });
      await api(ctx, owner, companyId).get(path).expect(200);
    }
    await api(ctx, owner, companyId).post('/billing-probe').expect(201); // модулиар хязгаарлаагүй route
    const info = (await api(ctx, owner, companyId).get('/billing/subscription').expect(200)).body as SubscriptionInfo;
    expect(info.modules).not.toContain('inventory');
    expect(info.modules).toContain('ledger');
  });

  it('гишүүн бус хүнд багцын мэдээлэл ил гарахгүй (403 модулийн алдаа биш)', async () => {
    const res = await api(ctx, outsider, companyId).post('/inventory-probe');
    expect(res.status).toBe(403);
    expect(res.body.error).not.toBe(MODULE_NOT_IN_PLAN);
    const anon = await api(ctx, null, companyId).post('/inventory-probe');
    expect(anon.body.error).not.toBe(MODULE_NOT_IN_PLAN);
  });

  it('read_only + модуль дутуу → 402 эхэлж', async () => {
    await patchSubscription(ctx, companyId, { status: 'read_only' });
    const res = await api(ctx, owner, companyId).post('/inventory-probe').expect(402);
    expect(res.body.message).toBe(SUBSCRIPTION_READ_ONLY_MESSAGE);
  });

  it('business багц → зөвшөөрнө', async () => {
    await patchSubscription(ctx, companyId, { status: 'active' });
    await setPlan(companyId, 'business');
    for (const [, path] of probes) await api(ctx, owner, companyId).post(path).expect(201);
  });

  it('захиалгагүй компани → зөвшөөрнө, modules = null', async () => {
    const id = await insertCompanyWithoutSubscription(ctx, owner);
    for (const [, path] of probes) await api(ctx, owner, id).post(path).expect(201);
    const info = (await api(ctx, owner, id).get('/billing/subscription').expect(200)).body as SubscriptionInfo;
    expect(info.modules).toBeNull();
  });
});
