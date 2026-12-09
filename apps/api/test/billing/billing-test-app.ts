import { Controller, Get, type INestApplication, Post } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import type { AuthResponse, CompanyRole, CompanySummary } from '@sanhuu/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { DbModule } from '../../src/db/db.module';
import { DbService } from '../../src/db/db.service';
import { BillingClock } from '../../src/modules/billing/billing-clock';
import { BillingInvoicesService } from '../../src/modules/billing/billing-invoices.service';
import { BillingModule } from '../../src/modules/billing/billing.module';
import {
  QpayClient,
  type QpayCreateInvoiceInput,
  QpayError,
  type QpayInvoiceResult,
  type QpayPaymentCheckResult,
  type QpayPaymentRow,
  QPAY_MESSAGES,
} from '../../src/modules/billing/qpay/qpay.client';
import { PosApiClient, PosApiError, type PosReceiptPayload, TinLookupClient } from '../../src/modules/ebarimt/posapi/posapi.client';
import { RequiresModule } from '../../src/common/requires-module';
import { TenantScoped } from '../../src/platform/auth/tenant';
import { PlatformModule } from '../../src/platform/platform.module';

/**
 * Billing e2e тестийн суурь: жинхэнэ PlatformModule (JWT auth, CompanyGuard, company.created event) +
 * BillingModule; QPay-ийн оронд `FakeQpayClient`, цагийн оронд `FakeClock`.
 * DB: sanhuu_billing_test (`sanhuu_app` role). Override: TEST_DATABASE_URL.
 * DB бэлтгэх (хоосон DB дээр л): drizzle-kit push --force + node scripts/db-setup.mjs (README/PHASE1).
 */
export const PUBLIC_API_URL = 'https://api.sanhuu.test';
export const CALLBACK_SECRET = 'billing-e2e-callback-secret-0123456789';
/** Тестийн "одоо" — бүх тест үүнээс эхэлнэ */
export const BASE_NOW = new Date('2026-11-29T04:00:00.000Z');
export const DAY_MS = 24 * 60 * 60 * 1000;

export class FakeClock extends BillingClock {
  current = new Date(BASE_NOW);
  now(): Date {
    return new Date(this.current.getTime());
  }
  set(d: Date): void {
    this.current = new Date(d.getTime());
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

/** QPay-г дуурайна: `pay()` дуудсан нэхэмжлэх л payment/check-д PAID мөртэй болно */
export class FakeQpayClient extends QpayClient {
  readonly created: (QpayCreateInvoiceInput & { qpayInvoiceId: string })[] = [];
  readonly checks: string[] = [];
  private readonly payments = new Map<string, QpayPaymentRow[]>();
  failCreate = false;
  failCheck = false;

  async createInvoice(input: QpayCreateInvoiceInput): Promise<QpayInvoiceResult> {
    if (this.failCreate) throw new QpayError('unavailable', QPAY_MESSAGES.network);
    const qpayInvoiceId = `fake-${randomUUID()}`;
    this.created.push({ ...input, qpayInvoiceId });
    return {
      invoiceId: qpayInvoiceId,
      qrText: `QR:${qpayInvoiceId}`,
      qrImage: 'iVBORw0KGgoAAAANSUhEUg==',
      paymentUrl: `https://s.qpay.test/${qpayInvoiceId}`,
      deeplinks: [{ name: 'Khan bank', description: 'Хаан банк', logo: null, link: `khanbank://q?${qpayInvoiceId}` }],
    };
  }

  async checkPayment(qpayInvoiceId: string): Promise<QpayPaymentCheckResult> {
    this.checks.push(qpayInvoiceId);
    if (this.failCheck) throw new QpayError('unavailable', QPAY_MESSAGES.network);
    const rows = this.payments.get(qpayInvoiceId) ?? [];
    return { count: rows.length, rows };
  }

  /** Тухайн QPay нэхэмжлэхэд PAID мөр нэмнэ */
  pay(qpayInvoiceId: string, amount: string, paymentId = `pay-${randomUUID()}`): string {
    const row: QpayPaymentRow = {
      paymentId,
      status: 'PAID',
      amount,
      currency: 'MNT',
      paidAt: new Date().toISOString(),
      raw: { payment_id: paymentId, payment_status: 'PAID', payment_amount: amount, payment_currency: 'MNT' },
    };
    this.payments.set(qpayInvoiceId, [...(this.payments.get(qpayInvoiceId) ?? []), row]);
    return paymentId;
  }

  /** Манай нэхэмжлэхийн id-аар бүртгэгдсэн QPay дуудлага */
  byInvoice(invoiceId: string) {
    const c = this.created.find((x) => x.senderInvoiceNo === invoiceId);
    if (!c) throw new Error(`QPay invoice not created for ${invoiceId}`);
    return c;
  }
}

/** Хуурамч operator PosAPI: failCreate + retriable тохируулж алдаа дуурайна */
export class FakePosApi {
  created: PosReceiptPayload[] = [];
  cfgs: { baseUrl: string; trusted?: boolean }[] = [];
  failCreate: string | null = null;
  retriable = true;
  delayMs = 0;
  private seq = 0;

  reset(): void {
    this.created = [];
    this.cfgs = [];
    this.failCreate = null;
    this.retriable = true;
    this.delayMs = 0;
  }

  install(client: PosApiClient): void {
    client.createReceipt = async (cfg, payload) => {
      this.cfgs.push(cfg);
      if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
      if (this.failCreate) throw new PosApiError(this.failCreate, this.retriable);
      this.created.push(payload);
      this.seq += 1;
      return {
        id: `BILL${String(this.seq).padStart(8, '0')}`,
        lottery: 'AB 12345678',
        qrData: 'qr-data',
        status: 'SUCCESS',
        message: null,
        date: '2026-11-29 12:00:00',
      };
    };
  }
}

export const PLATFORM_EBARIMT_ENV: Record<string, string> = {
  PLATFORM_EBARIMT_POSAPI_URL: 'http://pos.operator.test:7080',
  PLATFORM_EBARIMT_MERCHANT_TIN: '1234567890',
  PLATFORM_EBARIMT_DISTRICT_CODE: '0101',
  PLATFORM_EBARIMT_CLASSIFICATION_CODE: '6311100',
};

/** Бусад модулийн tenant бичих endpoint-ийг дуурайна (write guard-ыг шалгах) */
@Controller('billing-probe')
class ProbeController {
  @Get()
  @TenantScoped()
  read() {
    return { ok: true };
  }

  @Post()
  @TenantScoped()
  write() {
    return { ok: true };
  }
}

/** Модулийн эрхийг шалгах probe-ууд (жинхэнэ inventory/fixed-assets/payroll controller-ийн оронд) */
@RequiresModule('inventory')
@Controller('inventory-probe')
class InventoryProbeController {
  @Get()
  @TenantScoped()
  read() {
    return { ok: true };
  }

  @Post()
  @TenantScoped()
  write() {
    return { ok: true };
  }
}

@RequiresModule('fixed_assets')
@Controller('fixed-assets-probe')
class FixedAssetsProbeController {
  @Get()
  @TenantScoped()
  read() {
    return { ok: true };
  }

  @Post()
  @TenantScoped()
  write() {
    return { ok: true };
  }
}

@RequiresModule('payroll')
@Controller('payroll-probe')
class PayrollProbeController {
  @Get()
  @TenantScoped()
  read() {
    return { ok: true };
  }

  @Post()
  @TenantScoped()
  write() {
    return { ok: true };
  }
}

export interface BillingTestContext {
  app: INestApplication;
  db: DbService;
  qpay: FakeQpayClient;
  clock: FakeClock;
  pos: FakePosApi;
  /** регистр → ТТД */
  tinMap: Map<string, string>;
  users: string[];
  companies: string[];
}

export interface TestUser {
  id: string;
  token: string;
}

export async function createBillingTestApp(): Promise<BillingTestContext> {
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_billing_test';
  if (!/_test(\?|$)/.test(url)) {
    throw new Error(`Billing e2e tests must run against a *_test database (DATABASE_URL=${url})`);
  }
  // DbService / JwtModule / billing config нь env-ийг DI эсвэл дуудах үед уншина
  process.env.DATABASE_URL = url;
  process.env.JWT_ACCESS_SECRET = 'billing-e2e-test-secret-0123456789abcdef';
  process.env.JWT_ACCESS_TTL = '15m';
  process.env.REFRESH_TTL_DAYS = '30';
  process.env.PUBLIC_API_URL = PUBLIC_API_URL;
  process.env.BILLING_CALLBACK_SECRET = CALLBACK_SECRET;

  const qpay = new FakeQpayClient();
  const clock = new FakeClock();
  const moduleRef = await Test.createTestingModule({
    imports: [EventEmitterModule.forRoot(), DbModule, PlatformModule, BillingModule],
    controllers: [ProbeController, InventoryProbeController, FixedAssetsProbeController, PayrollProbeController],
  })
    .overrideProvider(QpayClient)
    .useValue(qpay)
    .overrideProvider(BillingClock)
    .useValue(clock)
    .compile();

  const db = moduleRef.get(DbService);
  const { rows } = await db.pool.query<{ t: string | null }>(`select to_regclass('billing.subscriptions')::text as t`);
  if (!rows[0]?.t) {
    await db.pool.end();
    throw new Error(
      'billing schema is missing in the test DB. On an EMPTY sanhuu_billing_test run (from apps/api): ' +
        'DATABASE_ADMIN_URL=postgres://postgres:...@localhost:5432/sanhuu_billing_test npx drizzle-kit push --force ' +
        '&& DATABASE_ADMIN_URL=... node scripts/db-setup.mjs',
    );
  }

  const app = moduleRef.createNestApplication({ logger: ['error'] });
  app.setGlobalPrefix('api');
  await app.init();
  app.get(BillingInvoicesService).pollMinIntervalMs = 0;
  const pos = new FakePosApi();
  pos.install(app.get(PosApiClient));
  const tinMap = new Map<string, string>();
  app.get(TinLookupClient).resolve = async (regNo) => tinMap.get(regNo) ?? null;
  return { app, db, qpay, clock, pos, tinMap, users: [], companies: [] };
}

/** Энэ тестийн үүсгэсэн өгөгдлийг устгаж app-ийг хаана (billing RLS-гүй, platform RLS-гүй) */
export async function destroyBillingTestApp(ctx: BillingTestContext | undefined): Promise<void> {
  if (!ctx) return;
  const { db, companies, users } = ctx;
  for (const id of companies) {
    await db.db.execute(sql`delete from billing.billing_receipts where company_id = ${id}`);
    await db.db.execute(sql`delete from billing.payments where company_id = ${id}`);
    await db.db.execute(sql`delete from billing.billing_invoices where company_id = ${id}`);
    await db.db.execute(sql`delete from billing.subscriptions where company_id = ${id}`);
    await db.db.execute(sql`delete from platform.company_users where company_id = ${id}`);
    await db.db.execute(sql`delete from platform.companies where id = ${id}`);
  }
  for (const id of users) {
    await db.db.execute(sql`delete from platform.refresh_tokens where user_id = ${id}`);
    await db.db.execute(sql`delete from platform.users where id = ${id}`);
  }
  await ctx.app.close();
}

export async function registerUser(ctx: BillingTestContext, prefix = 'billing'): Promise<TestUser> {
  const email = `${prefix}.${Date.now()}.${randomBytes(4).toString('hex')}@test.mn`;
  const res = await request(ctx.app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'Nuuts-Ug-123', fullName: 'Тест Хэрэглэгч' })
    .expect(201);
  const body = res.body as AuthResponse;
  ctx.users.push(body.user.id);
  return { id: body.user.id, token: body.accessToken };
}

/** POST /api/companies — company.created event → туршилтын захиалга */
export async function createCompany(ctx: BillingTestContext, owner: TestUser, name = 'Тест ХХК'): Promise<string> {
  const res = await request(ctx.app.getHttpServer())
    .post('/api/companies')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name, registrationNumber: '1234567', startYear: 2026 })
    .expect(201);
  const id = (res.body as CompanySummary).id;
  ctx.companies.push(id);
  return id;
}

/** Event-гүйгээр (захиалгагүй) компани + owner гишүүнчлэл шууд оруулна — бусад модулийн тестүүд шиг */
export async function insertCompanyWithoutSubscription(ctx: BillingTestContext, owner: TestUser): Promise<string> {
  const id = randomUUID();
  await ctx.db.db.execute(
    sql`insert into platform.companies (id, name, registration_number) values (${id}, 'Захиалгагүй ХХК', '7654321')`,
  );
  await addMember(ctx, id, owner, 'owner');
  ctx.companies.push(id);
  return id;
}

export async function addMember(ctx: BillingTestContext, companyId: string, user: TestUser, role: CompanyRole) {
  await ctx.db.db.execute(
    sql`insert into platform.company_users (company_id, user_id, role) values (${companyId}, ${user.id}, ${role})`,
  );
}

/** Bearer + X-Company-Id-тэй хүсэлт */
export function api(ctx: BillingTestContext, user: TestUser | null, companyId?: string) {
  const server = ctx.app.getHttpServer();
  const h: Record<string, string> = {};
  if (user) h.Authorization = `Bearer ${user.token}`;
  if (companyId) h['X-Company-Id'] = companyId;
  return {
    get: (path: string) => request(server).get(`/api${path}`).set(h),
    post: (path: string, body?: object) => request(server).post(`/api${path}`).set(h).send(body ?? {}),
  };
}

/** QPay-д өгсөн callback URL-ийг `api()`-д өгөх зам болгоно (PUBLIC_API_URL + '/api'-гүй) */
export function callbackPath(ctx: BillingTestContext, invoiceId: string): string {
  const url = ctx.qpay.byInvoice(invoiceId).callbackUrl;
  const prefix = `${PUBLIC_API_URL}/api`;
  if (!url.startsWith(prefix)) throw new Error(`unexpected callback url ${url}`);
  return url.slice(prefix.length);
}

export interface SubscriptionRowDto {
  status: string;
  plan_code: string;
  period: string | null;
  current_period_start: Date | null;
  current_period_end: Date | null;
  trial_ends_at: Date | null;
  grace_ends_at: Date | null;
}

export async function subscriptionRow(ctx: BillingTestContext, companyId: string): Promise<SubscriptionRowDto | undefined> {
  const { rows } = await ctx.db.pool.query<SubscriptionRowDto>(
    `select s.status, p.code as plan_code, s.period, s.current_period_start, s.current_period_end,
            s.trial_ends_at, s.grace_ends_at
       from billing.subscriptions s join billing.plans p on p.id = s.plan_id
      where s.company_id = $1`,
    [companyId],
  );
  return rows[0];
}

/** Захиалгын мөрийг шууд засна (цаг хугацааг дуурайх) */
export async function patchSubscription(
  ctx: BillingTestContext,
  companyId: string,
  patch: { status?: string; currentPeriodEnd?: Date | null; graceEndsAt?: Date | null },
): Promise<void> {
  await ctx.db.pool.query(
    `update billing.subscriptions
        set status = coalesce($2::billing.subscription_status, status),
            current_period_end = case when $3::boolean then $4::timestamptz else current_period_end end,
            grace_ends_at = case when $5::boolean then $6::timestamptz else grace_ends_at end
      where company_id = $1`,
    [
      companyId,
      patch.status ?? null,
      'currentPeriodEnd' in patch,
      patch.currentPeriodEnd ?? null,
      'graceEndsAt' in patch,
      patch.graceEndsAt ?? null,
    ],
  );
}
