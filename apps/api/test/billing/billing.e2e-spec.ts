import { EventEmitter2 } from '@nestjs/event-emitter';
import type { BillingInvoice, BillingInvoiceDetail, BillingPlan, SubscriptionInfo } from '@sanhuu/shared';
import { COMPANY_CREATED } from '../../src/common/events';
import { addMonths } from '../../src/modules/billing/domain/period';
import { SubscriptionsService } from '../../src/modules/billing/subscriptions.service';
import {
  addMember,
  api,
  BASE_NOW,
  type BillingTestContext,
  callbackPath,
  CALLBACK_SECRET,
  createBillingTestApp,
  createCompany,
  DAY_MS,
  destroyBillingTestApp,
  patchSubscription,
  PUBLIC_API_URL,
  registerUser,
  subscriptionRow,
  type TestUser,
} from './billing-test-app';
import { signCallbackToken } from '../../src/modules/billing/domain/callback-token';

jest.setTimeout(60_000);

describe('Billing: plans, trial, checkout, QPay callback (e2e)', () => {
  let ctx: BillingTestContext;
  let owner: TestUser;
  let viewer: TestUser;
  let chief: TestUser;
  let companyId: string;
  const trialEnd = new Date(BASE_NOW.getTime() + 30 * DAY_MS);

  beforeAll(async () => {
    ctx = await createBillingTestApp();
    owner = await registerUser(ctx, 'owner');
    viewer = await registerUser(ctx, 'viewer');
    chief = await registerUser(ctx, 'chief');
    companyId = await createCompany(ctx, owner);
    await addMember(ctx, companyId, viewer, 'viewer');
    await addMember(ctx, companyId, chief, 'chief_accountant');
  });

  beforeEach(() => {
    ctx.clock.set(BASE_NOW);
    ctx.qpay.failCreate = false;
    ctx.qpay.failCheck = false;
  });

  afterAll(async () => {
    await destroyBillingTestApp(ctx);
  });

  const checkout = (user: TestUser, body: object, cid = companyId) => api(ctx, user, cid).post('/billing/checkout', body);
  const callback = (invoiceId: string) => api(ctx, null).post(callbackPath(ctx, invoiceId));

  it('GET /billing/plans — authenticated users get the seeded plans', async () => {
    await api(ctx, null).get('/billing/plans').expect(401);
    const plans = (await api(ctx, viewer).get('/billing/plans').expect(200)).body as BillingPlan[];
    expect(plans.map((p) => [p.code, p.name, p.monthlyPrice, p.yearlyPrice])).toEqual([
      ['starter', 'Эхлэл', '49000.00', '490000.00'],
      ['business', 'Бизнес', '99000.00', '990000.00'],
      ['office', 'Нягтлан оффис', '199000.00', '1990000.00'],
    ]);
    const starter = plans[0];
    expect(starter).toMatchObject({ maxUsers: 2, maxCompanies: 1 });
    expect(starter.modules).toEqual(expect.arrayContaining(['ledger', 'treasury', 'partners', 'ebarimt', 'reports']));
    expect(starter.modules).not.toContain('payroll');
    expect(plans[1].modules).toContain('payroll');
  });

  it('company creation starts a 30-day Бизнес trial (idempotent)', async () => {
    const info = (await api(ctx, viewer, companyId).get('/billing/subscription').expect(200)).body as SubscriptionInfo;
    expect(info).toMatchObject({ canWrite: true, daysLeft: 30 });
    expect(info.subscription).toMatchObject({
      status: 'trialing',
      period: null,
      plan: { code: 'business', name: 'Бизнес' },
      trialEndsAt: trialEnd.toISOString(),
      currentPeriodEnd: trialEnd.toISOString(),
      graceEndsAt: null,
    });

    // Дахин дуудах / event дахин ирэх → өөрчлөлтгүй
    ctx.clock.advance(5 * DAY_MS);
    await expect(ctx.app.get(SubscriptionsService).createTrial(companyId)).resolves.toBe(false);
    await ctx.app.get(EventEmitter2).emitAsync(COMPANY_CREATED, {
      companyId,
      createdByUserId: owner.id,
      startYear: 2026,
      fiscalYearStartMonth: 1,
    });
    expect((await subscriptionRow(ctx, companyId))?.trial_ends_at).toEqual(trialEnd);
  });

  it('GET /billing/subscription requires membership', async () => {
    const outsider = await registerUser(ctx, 'outsider');
    await api(ctx, outsider, companyId).get('/billing/subscription').expect(403);
    await api(ctx, null, companyId).get('/billing/subscription').expect(401);
  });

  it('checkout: owner only, validates input, unknown plan 404', async () => {
    await checkout(viewer, { planCode: 'business', period: 'monthly' }).expect(403);
    await checkout(chief, { planCode: 'business', period: 'monthly' }).expect(403);
    const bad = await checkout(owner, { planCode: 'business', period: 'weekly' }).expect(400);
    expect(JSON.stringify(bad.body.message)).toMatch(/period/);
    await checkout(owner, { planCode: 'platinum', period: 'monthly' }).expect(404);
    expect(ctx.qpay.created).toHaveLength(0);
  });

  let monthly: BillingInvoiceDetail;

  it('checkout creates a pending invoice + QPay invoice with QR/deeplinks; repeated checkout reuses it', async () => {
    monthly = (await checkout(owner, { planCode: 'business', period: 'monthly' }).expect(201)).body;
    expect(monthly).toMatchObject({
      planCode: 'business',
      planName: 'Бизнес',
      period: 'monthly',
      amount: '99000.00',
      status: 'pending',
      paidAt: null,
      qrImage: 'iVBORw0KGgoAAAANSUhEUg==',
      deeplinks: [{ name: 'Khan bank', description: 'Хаан банк', logo: null, link: expect.stringMatching(/^khanbank:/) }],
      expiresAt: new Date(BASE_NOW.getTime() + DAY_MS).toISOString(),
    });
    expect(monthly.number).toMatch(/^ТН-2026-\d{6}$/);
    expect(monthly.qrText).toMatch(/^QR:/);
    expect(monthly.paymentUrl).toMatch(/^https:\/\/s\.qpay\.test\//);

    const sent = ctx.qpay.byInvoice(monthly.id);
    expect(sent).toMatchObject({ amount: '99000.00', receiverCode: 'terminal' });
    expect(sent.description).toContain(monthly.number);
    expect(sent.callbackUrl).toBe(
      `${PUBLIC_API_URL}/api/billing/qpay/callback?invoice=${monthly.id}&token=${signCallbackToken(CALLBACK_SECRET, monthly.id)}`,
    );

    const again = (await checkout(owner, { planCode: 'business', period: 'monthly' }).expect(201)).body;
    expect(again.id).toBe(monthly.id);
    expect(ctx.qpay.created).toHaveLength(1);
  });

  it('QPay failure → 502 (Mongolian) and the invoice is cancelled', async () => {
    ctx.qpay.failCreate = true;
    const res = await checkout(owner, { planCode: 'starter', period: 'yearly' }).expect(502);
    expect(res.body.message).toMatch(/QPay-тэй холбогдож чадсангүй/);
    const list = (await api(ctx, owner, companyId).get('/billing/invoices').expect(200)).body as BillingInvoice[];
    expect(list[0]).toMatchObject({ planCode: 'starter', period: 'yearly', status: 'cancelled', amount: '490000.00' });
  });

  it('GET /billing/invoices: owner and chief accountant only', async () => {
    await api(ctx, viewer, companyId).get('/billing/invoices').expect(403);
    const list = (await api(ctx, chief, companyId).get('/billing/invoices').expect(200)).body as BillingInvoice[];
    expect(list.map((i) => i.id)).toContain(monthly.id);
    expect(list[0]).not.toHaveProperty('qrImage');
  });

  it('callback with a bad or missing token → 403 without calling QPay', async () => {
    const pub = api(ctx, null);
    await pub.post(`/billing/qpay/callback?invoice=${monthly.id}&token=nope`).expect(403);
    await pub.post(`/billing/qpay/callback?invoice=${monthly.id}`).expect(403);
    await pub.post('/billing/qpay/callback').expect(403);
    const otherToken = signCallbackToken(CALLBACK_SECRET, '00000000-0000-4000-8000-000000000000');
    await pub.post(`/billing/qpay/callback?invoice=${monthly.id}&token=${otherToken}`).expect(403);
    const wrongSecret = signCallbackToken('some-other-secret-0123456789', monthly.id);
    await pub.post(`/billing/qpay/callback?invoice=${monthly.id}&token=${wrongSecret}`).expect(403);
    expect(ctx.qpay.checks).toHaveLength(0);
  });

  it('payment/check says unpaid → stays pending (callback and status poll); body is ignored', async () => {
    const res = await api(ctx, null)
      .post(callbackPath(ctx, monthly.id))
      .send({ payment_status: 'PAID', payment_amount: 99000 })
      .expect(200);
    expect(res.body).toEqual({ invoiceId: monthly.id, status: 'pending' });

    const polled = (await api(ctx, owner, companyId).get(`/billing/invoices/${monthly.id}/status`).expect(200))
      .body as BillingInvoiceDetail;
    expect(polled).toMatchObject({ status: 'pending', paidAt: null });
    expect(polled.qrImage).toBeTruthy();
    expect(ctx.qpay.checks).toEqual([sentId(monthly.id), sentId(monthly.id)]);
    expect((await subscriptionRow(ctx, companyId))?.status).toBe('trialing');

    // QPay унасан үед poll 5xx өгөхгүй
    ctx.qpay.failCheck = true;
    await api(ctx, owner, companyId).get(`/billing/invoices/${monthly.id}/status`).expect(200);
  });

  it('status poll: unknown / foreign invoice → 404, bad id → 400', async () => {
    const other = await createCompany(ctx, owner, 'Өөр ХХК');
    await api(ctx, owner, other).get(`/billing/invoices/${monthly.id}/status`).expect(404);
    await api(ctx, owner, companyId).get('/billing/invoices/not-a-uuid/status').expect(400);
  });

  it('partial payment keeps the invoice pending', async () => {
    const partial = (await checkout(owner, { planCode: 'starter', period: 'monthly' }).expect(201)).body;
    ctx.qpay.pay(sentId(partial.id), '10000.00');
    expect((await callback(partial.id).expect(200)).body.status).toBe('pending');
    expect((await subscriptionRow(ctx, companyId))?.status).toBe('trialing');
    const { rows } = await ctx.db.pool.query('select amount from billing.payments where invoice_id = $1', [partial.id]);
    expect(rows).toEqual([{ amount: '10000.00' }]);
  });

  it('callback paid → invoice paid, subscription active, monthly period stacks on the remaining trial', async () => {
    ctx.clock.advance(3 * DAY_MS);
    const paymentId = ctx.qpay.pay(sentId(monthly.id), '99000.00');
    const res = await callback(monthly.id).expect(200);
    expect(res.body).toEqual({ invoiceId: monthly.id, status: 'paid' });

    const sub = await subscriptionRow(ctx, companyId);
    expect(sub).toMatchObject({ status: 'active', plan_code: 'business', period: 'monthly', grace_ends_at: null });
    expect(sub?.current_period_end).toEqual(addMonths(trialEnd, 1));
    expect(sub?.current_period_start).toEqual(ctx.clock.now());

    const polled = (await api(ctx, owner, companyId).get(`/billing/invoices/${monthly.id}/status`).expect(200))
      .body as BillingInvoiceDetail;
    expect(polled).toMatchObject({ status: 'paid', paidAt: ctx.clock.now().toISOString(), qrImage: null, deeplinks: [] });

    const { rows } = await ctx.db.pool.query(
      'select provider, provider_payment_id, amount from billing.payments where invoice_id = $1',
      [monthly.id],
    );
    expect(rows).toEqual([{ provider: 'qpay', provider_payment_id: paymentId, amount: '99000.00' }]);

    const info = (await api(ctx, viewer, companyId).get('/billing/subscription').expect(200)).body as SubscriptionInfo;
    expect(info.subscription).toMatchObject({ status: 'active', period: 'monthly' });
    expect(info.canWrite).toBe(true);
  });

  it('duplicate callbacks are idempotent (no double extension, no duplicate payment)', async () => {
    const before = await subscriptionRow(ctx, companyId);
    const checks = ctx.qpay.checks.length;
    for (let i = 0; i < 2; i++) {
      expect((await callback(monthly.id).expect(200)).body).toEqual({ invoiceId: monthly.id, status: 'paid' });
    }
    // Зэрэг ирсэн callback-ууд ч нэг л удаа сунгана
    await Promise.all([callback(monthly.id).expect(200), callback(monthly.id).expect(200)]);
    expect(await subscriptionRow(ctx, companyId)).toEqual(before);
    expect(ctx.qpay.checks.length).toBe(checks); // paid нэхэмжлэхийг QPay-ээс дахин шалгахгүй
    const { rows } = await ctx.db.pool.query('select count(*)::int as n from billing.payments where invoice_id = $1', [
      monthly.id,
    ]);
    expect(rows[0].n).toBe(1);
  });

  it('yearly renewal before expiry stacks on the current end and switches the plan', async () => {
    const before = await subscriptionRow(ctx, companyId);
    ctx.clock.advance(10 * DAY_MS);
    const yearly = (await checkout(owner, { planCode: 'office', period: 'yearly' }).expect(201)).body;
    expect(yearly.amount).toBe('1990000.00');
    ctx.qpay.pay(sentId(yearly.id), '1990000.00');
    // poll-оор ч төлбөр баталгаажина
    const polled = (await api(ctx, owner, companyId).get(`/billing/invoices/${yearly.id}/status`).expect(200)).body;
    expect(polled.status).toBe('paid');

    const sub = await subscriptionRow(ctx, companyId);
    expect(sub).toMatchObject({ status: 'active', plan_code: 'office', period: 'yearly' });
    expect(sub?.current_period_end).toEqual(addMonths(before!.current_period_end!, 12));
    // тасралтгүй төлбөртэй тул эхлэх огноо хадгалагдана
    expect(sub?.current_period_start).toEqual(before?.current_period_start);
  });

  it('paying after expiry (read_only) starts from now', async () => {
    const expired = await createCompany(ctx, owner, 'Хугацаа дууссан ХХК');
    await patchSubscription(ctx, expired, {
      status: 'read_only',
      currentPeriodEnd: new Date(BASE_NOW.getTime() - 40 * DAY_MS),
      graceEndsAt: new Date(BASE_NOW.getTime() - 33 * DAY_MS),
    });
    const inv = (await checkout(owner, { planCode: 'starter', period: 'monthly' }, expired).expect(201)).body;
    ctx.qpay.pay(sentId(inv.id), '49000.00');
    await callback(inv.id).expect(200);
    const sub = await subscriptionRow(ctx, expired);
    expect(sub).toMatchObject({ status: 'active', plan_code: 'starter', period: 'monthly', grace_ends_at: null });
    expect(sub?.current_period_start).toEqual(BASE_NOW);
    expect(sub?.current_period_end).toEqual(addMonths(BASE_NOW, 1));
  });

  function sentId(invoiceId: string): string {
    return ctx.qpay.byInvoice(invoiceId).qpayInvoiceId;
  }
});
