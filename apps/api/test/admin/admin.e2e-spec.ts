import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { DbModule } from '../../src/db/db.module';
import { DbService } from '../../src/db/db.service';
import { AdminModule } from '../../src/modules/admin/admin.module';
import { BillingClock } from '../../src/modules/billing/billing-clock';
import { BillingModule } from '../../src/modules/billing/billing.module';
import { QpayClient } from '../../src/modules/billing/qpay/qpay.client';
import { PosApiClient, TinLookupClient } from '../../src/modules/ebarimt/posapi/posapi.client';
import { PlatformModule } from '../../src/platform/platform.module';
import {
  api,
  BASE_NOW,
  type BillingTestContext,
  createCompany,
  DAY_MS,
  destroyBillingTestApp,
  FakeClock,
  FakePosApi,
  FakeQpayClient,
  patchSubscription,
  registerUser,
  subscriptionRow,
  type TestUser,
} from '../billing/billing-test-app';

jest.setTimeout(60_000);

describe('Platform admin API (e2e)', () => {
  let ctx: BillingTestContext;
  let admin: TestUser;
  let noMfaAdmin: TestUser;
  let plain: TestUser;
  let owner: TestUser;
  let companyId: string;

  const A = () => api(ctx, admin);
  const q = async <T = any>(text: string, params: unknown[] = []) => (await ctx.db.pool.query(text, params)).rows as T[];

  beforeAll(async () => {
    const url =
      process.env.TEST_DATABASE_URL ?? 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_billing_test';
    if (!/_test(\?|$)/.test(url)) throw new Error(`Admin e2e must run against a *_test database (${url})`);
    process.env.DATABASE_URL = url;
    process.env.JWT_ACCESS_SECRET = 'admin-e2e-test-secret-0123456789abcdef';
    process.env.JWT_ACCESS_TTL = '15m';
    process.env.REFRESH_TTL_DAYS = '30';
    const qpay = new FakeQpayClient();
    const clock = new FakeClock();
    const moduleRef = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot(), DbModule, PlatformModule, BillingModule, AdminModule],
    })
      .overrideProvider(QpayClient)
      .useValue(qpay)
      .overrideProvider(BillingClock)
      .useValue(clock)
      .compile();
    const app = moduleRef.createNestApplication({ logger: ['error'] });
    app.setGlobalPrefix('api');
    await app.init();
    const pos = new FakePosApi();
    pos.install(app.get(PosApiClient));
    app.get(TinLookupClient).resolve = async () => null;
    ctx = { app, db: moduleRef.get(DbService), qpay, clock, pos, tinMap: new Map(), users: [], companies: [] };

    admin = await registerUser(ctx, 'adm');
    noMfaAdmin = await registerUser(ctx, 'adm-nomfa');
    plain = await registerUser(ctx, 'adm-plain');
    owner = await registerUser(ctx, 'adm-owner');
    await q(`update platform.users set is_platform_admin = true, totp_enabled_at = now() where id = $1`, [admin.id]);
    await q(`update platform.users set is_platform_admin = true where id = $1`, [noMfaAdmin.id]);
    companyId = await createCompany(ctx, owner, 'Админ Тест ХХК');
  });

  afterAll(async () => {
    await destroyBillingTestApp(ctx);
  });

  it('non-admin and admin without 2FA get 403; anonymous 401', async () => {
    for (const u of [plain, noMfaAdmin]) {
      await api(ctx, u).get('/admin/overview').expect(403);
      await api(ctx, u).post(`/admin/companies/${companyId}/extend`, { days: 5, reason: 'тест' }).expect(403);
    }
    const res = await api(ctx, noMfaAdmin).get('/admin/users').expect(403);
    expect(res.body.message).toBe('Админ үйлдэлд 2FA заавал');
    expect((await api(ctx, plain).get('/admin/users').expect(403)).body.message).toBe('Платформын админ эрх шаардлагатай');
    await api(ctx, null).get('/admin/overview').expect(401);
  });

  it('me() exposes isPlatformAdmin', async () => {
    expect((await api(ctx, admin).get('/auth/me').expect(200)).body.isPlatformAdmin).toBe(true);
    expect((await api(ctx, plain).get('/auth/me').expect(200)).body.isPlatformAdmin).toBe(false);
  });

  it('overview returns numbers', async () => {
    await q(`update billing.subscriptions set trial_ends_at = $2, current_period_end = $2 where company_id = $1`, [
      companyId,
      new Date(BASE_NOW.getTime() + 3 * DAY_MS),
    ]);
    const o = (await A().get('/admin/overview').expect(200)).body;
    expect(o.companies).toBeGreaterThanOrEqual(1);
    expect(o.users).toBeGreaterThanOrEqual(4);
    expect(o.byStatus.trialing).toBeGreaterThanOrEqual(1);
    expect(o.trialsEndingSoon.some((t: any) => t.companyId === companyId)).toBe(true);
    expect(o.newCompanies30d).toBeGreaterThanOrEqual(1);
    expect(o.mrr).toMatch(/^\d+\.\d{2}$/);
    expect(o.payments30d.amount).toMatch(/^\d+\.\d{2}$/);
  });

  it('company list, search and detail', async () => {
    const list = (await A().get('/admin/companies?search=Админ%20Тест&pageSize=10').expect(200)).body;
    const row = list.items.find((c: any) => c.id === companyId);
    expect(row).toMatchObject({ ownerEmail: expect.stringContaining('adm-owner'), memberCount: 1, status: 'trialing', planCode: 'business', activity30d: 0 });
    expect((await A().get(`/admin/companies?search=${encodeURIComponent('adm-owner')}`).expect(200)).body.items.some((c: any) => c.id === companyId)).toBe(true);
    expect((await A().get('/admin/companies?search=%25').expect(200)).body.items.some((c: any) => c.id === companyId)).toBe(false);
    expect((await A().get('/admin/companies?status=read_only&search=Админ%20Тест').expect(200)).body.items).toHaveLength(0);
    const d = (await A().get(`/admin/companies/${companyId}`).expect(200)).body;
    expect(d.members).toHaveLength(1);
    expect(d.invoices).toEqual([]);
    await A().get('/admin/companies/00000000-0000-4000-8000-000000000000').expect(404);
    await A().get('/admin/companies/not-a-uuid').expect(400);
  });

  it('extends a trial and an expired (read_only) subscription', async () => {
    const before = await subscriptionRow(ctx, companyId);
    const d = (await A().post(`/admin/companies/${companyId}/extend`, { days: 10, reason: 'Туршилт сунгав' }).expect(200)).body;
    const after = await subscriptionRow(ctx, companyId);
    expect(after!.status).toBe('trialing');
    expect(after!.trial_ends_at!.getTime()).toBe(before!.trial_ends_at!.getTime() + 10 * DAY_MS);
    expect(d.status).toBe('trialing');

    await patchSubscription(ctx, companyId, { status: 'read_only', currentPeriodEnd: new Date(BASE_NOW.getTime() - 30 * DAY_MS), graceEndsAt: new Date(BASE_NOW.getTime() - 20 * DAY_MS) });
    const d2 = (await A().post(`/admin/companies/${companyId}/extend`, { days: 15, reason: 'Хугацаа сунгав' }).expect(200)).body;
    const s = await subscriptionRow(ctx, companyId);
    expect(s!.status).toBe('active');
    expect(s!.grace_ends_at).toBeNull();
    expect(s!.current_period_end!.getTime()).toBe(BASE_NOW.getTime() + 15 * DAY_MS);
    expect(d2.status).toBe('active');
    await A().post(`/admin/companies/${companyId}/extend`, { days: 0, reason: 'x' }).expect(400);
  });

  it('changes plan without touching the period', async () => {
    const before = await subscriptionRow(ctx, companyId);
    const plans = await q<{ code: string }>(`select code from billing.plans where is_active and code <> $1 order by sort_order limit 1`, [before!.plan_code]);
    const target = plans[0].code;
    await A().post(`/admin/companies/${companyId}/plan`, { planCode: target, reason: 'Багц солив' }).expect(200);
    const after = await subscriptionRow(ctx, companyId);
    expect(after!.plan_code).toBe(target);
    expect(after!.current_period_end).toEqual(before!.current_period_end);
    expect(after!.status).toBe('active');
    await A().post(`/admin/companies/${companyId}/plan`, { planCode: 'nope', reason: 'Алдаа' }).expect(404);
  });

  it('manual payment extends by the period, creates invoice/payment/receipt; duplicate reference -> 409', async () => {
    const endBefore = (await subscriptionRow(ctx, companyId))!.current_period_end!;
    const ref = `BANK-${Date.now()}`;
    const body = { planCode: 'business', period: 'monthly', amount: '90000.00', paidAt: '2026-11-28', reference: ref, note: 'Хаан банк' };
    const d = (await A().post(`/admin/companies/${companyId}/manual-payment`, body).expect(200)).body;
    const s = await subscriptionRow(ctx, companyId);
    expect(s!.status).toBe('active');
    expect(s!.plan_code).toBe('business');
    expect(s!.current_period_end!.getTime()).toBeGreaterThan(endBefore.getTime() + 27 * DAY_MS);
    const inv = d.invoices.find((i: any) => i.reference === ref);
    expect(inv).toMatchObject({ status: 'paid', provider: 'manual', amount: '90000.00' });
    expect(inv.number).toMatch(/^ТН-\d{4}-\d{6}$/);
    const rc = await q(`select status from billing.billing_receipts where invoice_id = $1`, [inv.id]);
    expect(rc).toHaveLength(1);
    const pay = await q(`select provider, provider_payment_id from billing.payments where invoice_id = $1`, [inv.id]);
    expect(pay).toEqual([{ provider: 'manual', provider_payment_id: ref }]);

    const dup = await A().post(`/admin/companies/${companyId}/manual-payment`, body).expect(409);
    expect(dup.body.message).toBeTruthy();
    expect(await q(`select 1 from billing.billing_invoices where company_id = $1`, [companyId])).toHaveLength(1);
    expect((await subscriptionRow(ctx, companyId))!.current_period_end).toEqual(s!.current_period_end);
    await A().post(`/admin/companies/${companyId}/manual-payment`, { ...body, reference: 'ab' }).expect(400);
    await A().post(`/admin/companies/${companyId}/manual-payment`, { ...body, reference: 'X-future', paidAt: '2030-01-01' }).expect(400);
  });

  it('users: list/search, deactivate (self 400, tokens revoked), activate, reset-mfa', async () => {
    const list = (await A().get(`/admin/users?search=${encodeURIComponent('adm-owner')}`).expect(200)).body;
    const row = list.items.find((u: any) => u.id === owner.id);
    expect(row).toMatchObject({ companyCount: 1, mfaEnabled: false, isActive: true, isPlatformAdmin: false });
    expect((await A().get('/admin/users?pageSize=500').expect(400)).body).toBeDefined();

    await A().post(`/admin/users/${admin.id}/deactivate`).expect(400);
    expect(await q(`select 1 from platform.refresh_tokens where user_id = $1 and revoked_at is null`, [plain.id])).not.toHaveLength(0);
    const off = (await A().post(`/admin/users/${plain.id}/deactivate`).expect(200)).body;
    expect(off.isActive).toBe(false);
    expect(await q(`select 1 from platform.refresh_tokens where user_id = $1 and revoked_at is null`, [plain.id])).toHaveLength(0);
    await api(ctx, plain).get('/auth/me').expect(401);
    expect((await A().post(`/admin/users/${plain.id}/activate`).expect(200)).body.isActive).toBe(true);

    await q(`update platform.users set totp_enabled_at = now(), totp_secret_enc = 'x' where id = $1`, [owner.id]);
    await q(`insert into platform.mfa_recovery_codes (user_id, code_hash) values ($1, 'h1'), ($1, 'h2')`, [owner.id]);
    const r = (await A().post(`/admin/users/${owner.id}/reset-mfa`).expect(200)).body;
    expect(r.mfaEnabled).toBe(false);
    const u = (await q(`select totp_secret_enc, totp_enabled_at from platform.users where id = $1`, [owner.id]))[0];
    expect(u).toEqual({ totp_secret_enc: null, totp_enabled_at: null });
    expect(await q(`select 1 from platform.mfa_recovery_codes where user_id = $1`, [owner.id])).toHaveLength(0);
    await A().post('/admin/users/00000000-0000-4000-8000-000000000000/activate').expect(404);
  });

  it('writes audit rows with correct actions and shows them in company detail', async () => {
    const rows = await q<{ action: string; user_id: string; meta: any }>(
      `select action, user_id, meta from platform.audit_log where action like 'admin.%' and (company_id = $1 or entity_id = any($2::text[])) order by id`,
      [companyId, [plain.id, owner.id]],
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['admin.extend', 'admin.change_plan', 'admin.manual_payment', 'admin.user_deactivate', 'admin.user_activate', 'admin.user_reset_mfa']),
    );
    expect(rows.every((r) => r.user_id === admin.id)).toBe(true);
    expect(rows.find((r) => r.action === 'admin.extend')!.meta).toMatchObject({ days: 10, reason: 'Туршилт сунгав' });
    expect(rows.find((r) => r.action === 'admin.manual_payment')!.meta).toMatchObject({ planCode: 'business', amount: '90000.00' });
    const d = (await A().get(`/admin/companies/${companyId}`).expect(200)).body;
    expect(d.adminActions.length).toBeGreaterThanOrEqual(4);
    expect(d.adminActions[0].byEmail).toContain('adm.');
  });
});
