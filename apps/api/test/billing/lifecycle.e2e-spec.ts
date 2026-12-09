import { SUBSCRIPTION_READ_ONLY_MESSAGE, type SubscriptionInfo } from '@sanhuu/shared';
import { BillingLifecycleService } from '../../src/modules/billing/billing-lifecycle.service';
import {
  addMember,
  api,
  BASE_NOW,
  type BillingTestContext,
  callbackPath,
  createBillingTestApp,
  createCompany,
  DAY_MS,
  destroyBillingTestApp,
  insertCompanyWithoutSubscription,
  patchSubscription,
  registerUser,
  subscriptionRow,
  type TestUser,
} from './billing-test-app';

jest.setTimeout(60_000);

describe('Billing: lifecycle job and read-only write guard (e2e)', () => {
  let ctx: BillingTestContext;
  let owner: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let companyId: string;
  const trialEnd = new Date(BASE_NOW.getTime() + 30 * DAY_MS);
  const graceEnd = new Date(trialEnd.getTime() + 7 * DAY_MS);

  beforeAll(async () => {
    ctx = await createBillingTestApp();
    owner = await registerUser(ctx, 'lc-owner');
    accountant = await registerUser(ctx, 'lc-accountant');
    outsider = await registerUser(ctx, 'lc-outsider');
    companyId = await createCompany(ctx, owner);
    await addMember(ctx, companyId, accountant, 'accountant');
  });

  afterAll(async () => {
    await destroyBillingTestApp(ctx);
  });

  const lifecycle = () => ctx.app.get(BillingLifecycleService);
  const info = async (cid = companyId) =>
    (await api(ctx, accountant, cid).get('/billing/subscription').expect(200)).body as SubscriptionInfo;

  it('before expiry the job changes nothing and writes are allowed', async () => {
    ctx.clock.set(new Date(trialEnd.getTime() - 1000));
    await lifecycle().run();
    expect((await subscriptionRow(ctx, companyId))?.status).toBe('trialing');
    await api(ctx, accountant, companyId).post('/billing-probe').expect(201);
  });

  it('trial expiry → grace (7 days, still writable)', async () => {
    ctx.clock.set(new Date(trialEnd.getTime() + 60_000));
    const r = await lifecycle().run();
    expect(r.toGrace).toBeGreaterThanOrEqual(1);
    const sub = await subscriptionRow(ctx, companyId);
    expect(sub).toMatchObject({ status: 'grace', grace_ends_at: graceEnd });

    const i = await info();
    expect(i).toMatchObject({ canWrite: true, daysLeft: 7 });
    expect(i.subscription).toMatchObject({ status: 'grace', graceEndsAt: graceEnd.toISOString() });
    await api(ctx, accountant, companyId).post('/billing-probe').expect(201);

    // Дахин ажиллуулахад өөрчлөлтгүй
    await lifecycle().run();
    expect(await subscriptionRow(ctx, companyId)).toEqual(sub);
  });

  it('grace end → read_only (data kept)', async () => {
    ctx.clock.set(graceEnd);
    const r = await lifecycle().run();
    expect(r.toReadOnly).toBeGreaterThanOrEqual(1);
    expect(await subscriptionRow(ctx, companyId)).toMatchObject({ status: 'read_only', grace_ends_at: graceEnd });
    const i = await info();
    expect(i).toMatchObject({ canWrite: false, daysLeft: 0 });
    expect(i.subscription?.status).toBe('read_only');
  });

  it('read_only: non-GET tenant request → 402, GET allowed, billing checkout allowed', async () => {
    const res = await api(ctx, accountant, companyId).post('/billing-probe').expect(402);
    expect(res.body).toMatchObject({ statusCode: 402, message: SUBSCRIPTION_READ_ONLY_MESSAGE });
    await api(ctx, accountant, companyId).get('/billing-probe').expect(200);
    await api(ctx, owner, companyId).get('/billing/invoices').expect(200);
    await api(ctx, owner, companyId).post('/billing/checkout', { planCode: 'business', period: 'monthly' }).expect(201);
  });

  it('read_only status is not revealed to non-members / anonymous callers', async () => {
    await api(ctx, outsider, companyId).post('/billing-probe').expect(403);
    await api(ctx, null, companyId).post('/billing-probe').expect(401);
  });

  it('non-tenant routes ignore X-Company-Id (creating another company still works)', async () => {
    const res = await api(ctx, owner, companyId)
      .post('/companies', { name: 'Шинэ ХХК', registrationNumber: '1111111', startYear: 2026 })
      .expect(201);
    ctx.companies.push(res.body.id);
  });

  it('paying unlocks writes immediately', async () => {
    const [inv] = (await api(ctx, owner, companyId).get('/billing/invoices').expect(200)).body;
    ctx.qpay.pay(ctx.qpay.byInvoice(inv.id).qpayInvoiceId, inv.amount);
    await api(ctx, null).post(callbackPath(ctx, inv.id)).expect(200);
    const sub = await subscriptionRow(ctx, companyId);
    expect(sub).toMatchObject({ status: 'active', grace_ends_at: null });
    await api(ctx, accountant, companyId).post('/billing-probe').expect(201);
    expect((await info()).canWrite).toBe(true);
  });

  it('cancelled blocks writes too', async () => {
    const cid = await createCompany(ctx, owner, 'Цуцлагдсан ХХК');
    await patchSubscription(ctx, cid, { status: 'cancelled' });
    await api(ctx, owner, cid).post('/billing-probe').expect(402);
    await api(ctx, owner, cid).get('/billing-probe').expect(200);
  });

  it('the guard uses date-based state even if the job has not run yet', async () => {
    ctx.clock.set(BASE_NOW);
    const cid = await createCompany(ctx, owner, 'Хоцорсон ХХК');
    await patchSubscription(ctx, cid, { currentPeriodEnd: new Date(BASE_NOW.getTime() - 3 * DAY_MS) });
    await api(ctx, owner, cid).post('/billing-probe').expect(201); // grace
    await patchSubscription(ctx, cid, { currentPeriodEnd: new Date(BASE_NOW.getTime() - 8 * DAY_MS) });
    await api(ctx, owner, cid).post('/billing-probe').expect(402); // grace дууссан
    expect((await subscriptionRow(ctx, cid))?.status).toBe('trialing'); // хадгалсан төлөв хэвээр
    await lifecycle().run();
    expect((await subscriptionRow(ctx, cid))?.status).toBe('read_only');
  });

  it('company without a subscription row is unaffected', async () => {
    const cid = await insertCompanyWithoutSubscription(ctx, owner);
    await api(ctx, owner, cid).post('/billing-probe').expect(201);
    await api(ctx, accountant, cid).get('/billing/subscription').expect(403); // гишүүн биш
    const res = await api(ctx, owner, cid).get('/billing/subscription').expect(200);
    expect(res.body).toEqual({ subscription: null, canWrite: true, daysLeft: null, modules: null });
    ctx.clock.set(new Date(BASE_NOW.getTime() + 400 * DAY_MS));
    await lifecycle().run();
    expect(await subscriptionRow(ctx, cid)).toBeUndefined();
    await api(ctx, owner, cid).post('/billing-probe').expect(201);
  });

  it('pending invoices expire after 24h; a late QPay payment is still honoured', async () => {
    ctx.clock.set(BASE_NOW);
    const cid = await createCompany(ctx, owner, 'Нэхэмжлэх ХХК');
    const inv = (await api(ctx, owner, cid).post('/billing/checkout', { planCode: 'starter', period: 'monthly' }).expect(201))
      .body;
    ctx.clock.advance(DAY_MS);
    const r = await lifecycle().run();
    expect(r.invoicesExpired).toBeGreaterThanOrEqual(1);
    const list = (await api(ctx, owner, cid).get('/billing/invoices').expect(200)).body;
    expect(list[0]).toMatchObject({ id: inv.id, status: 'expired' });

    // Хугацаа дууссан нэхэмжлэхийг дахин ашиглахгүй — шинийг үүсгэнэ
    const fresh = (await api(ctx, owner, cid).post('/billing/checkout', { planCode: 'starter', period: 'monthly' }).expect(201))
      .body;
    expect(fresh.id).not.toBe(inv.id);

    ctx.qpay.pay(ctx.qpay.byInvoice(inv.id).qpayInvoiceId, '49000.00');
    expect((await api(ctx, null).post(callbackPath(ctx, inv.id)).expect(200)).body.status).toBe('paid');
    expect(await subscriptionRow(ctx, cid)).toMatchObject({ status: 'active', plan_code: 'starter' });
  });
});
