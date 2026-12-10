import {
  type DynamicModule,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  type INestApplication,
  type Type,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { COMPANY_CREATED, type CompanyCreatedEvent } from '../../src/common/events';
import { DbModule } from '../../src/db/db.module';
import { DbService } from '../../src/db/db.service';
import { LedgerModule } from '../../src/modules/ledger/ledger.module';
import * as tenant from '../../src/platform/auth/tenant';

/**
 * Ledger e2e тестийн суурь. Platform-ын жинхэнэ guard-аас хамаарахгүйн тулд AuthGuard/CompanyGuard-ыг
 * test header-ээр (x-test-user, x-company-id, x-test-role) ажилладаг хуурамч guard-аар сольно.
 * Зөвхөн *_test DB дээр ажиллана; үүсгэсэн компаниудын өгөгдлийг төгсгөлд нь устгана.
 */
const ROLES_KEY: string = (tenant as { ROLES_KEY?: string }).ROLES_KEY ?? 'tenant_roles';

class FakeAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const id = req.header('x-test-user');
    if (!id) throw new UnauthorizedException();
    req.user = { id, email: 'ledger-test@local' };
    return true;
  }
}

class FakeCompanyGuard implements CanActivate {
  private readonly reflector = new Reflector();
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const companyId = req.header('x-company-id');
    if (!companyId) throw new ForbiddenException('X-Company-Id шаардлагатай');
    const role = req.header('x-test-role') ?? 'owner';
    const allowed = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (allowed?.length && !allowed.includes(role)) throw new ForbiddenException('Эрх хүрэлцэхгүй');
    req.company = { id: companyId, role };
    return true;
  }
}

export interface LedgerTestContext {
  app: INestApplication;
  db: DbService;
  events: EventEmitter2;
  userId: string;
  /** Үүсгэсэн компаниуд — төгсгөлд цэвэрлэнэ */
  companies: string[];
}

/** `imports` — LedgerModule-оос гадна нэмж ачаалах модулиуд (жишээ нь TreasuryModule) */
export async function createLedgerTestApp(
  opts: { imports?: (Type<unknown> | DynamicModule)[] } = {},
): Promise<LedgerTestContext> {
  // Анхдагч: RLS идэвхтэй sanhuu_app role-оор ledger test DB. Override: TEST_DATABASE_URL.
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_ledger_test';
  process.env.DATABASE_URL = url;
  if (!/_test(\?|$)/.test(url)) {
    throw new Error(`Ledger e2e tests must run against a *_test database (DATABASE_URL=${url || '<unset>'})`);
  }

  const moduleRef = await Test.createTestingModule({
    imports: [EventEmitterModule.forRoot(), DbModule, LedgerModule, ...(opts.imports ?? [])],
  })
    .overrideGuard(tenant.AuthGuard)
    .useValue(new FakeAuthGuard())
    .overrideGuard(tenant.CompanyGuard)
    .useValue(new FakeCompanyGuard())
    .compile();

  const app = moduleRef.createNestApplication({ logger: ['error', 'warn'] });
  app.setGlobalPrefix('api');
  await app.init();

  const db = app.get(DbService);
  const userId = randomUUID();
  await db.db.execute(
    sql`insert into platform.users (id, email, password_hash, full_name) values (${userId}, ${`ledger-${userId}@test.local`}, 'x', 'Ledger Test')`,
  );
  return { app, db, events: app.get(EventEmitter2), userId, companies: [] };
}

/** Энэ тестийн үүсгэсэн компаниудын бүх өгөгдлийг устгаж, app-ийг хаана (бусад тест файлд нөлөөлөхгүй) */
export async function destroyLedgerTestApp(ctx: LedgerTestContext | undefined): Promise<void> {
  if (!ctx) return;
  const { db, companies, userId } = ctx;
  for (const id of companies) {
    // RLS идэвхтэй (sanhuu_app role) үед ч ажиллахын тулд tenant тохируулна
    await db.withTenant(id, async (tx) => {
      // arap → treasury → ledger → partners (FK дарааллаар)
      await tx.execute(sql`delete from arap.settlements where company_id = ${id}`);
      await tx.execute(sql`delete from treasury.bank_statement_lines where company_id = ${id}`);
      await tx.execute(sql`delete from treasury.bank_statement_imports where company_id = ${id}`);
      await tx.execute(sql`delete from treasury.bank_rules where company_id = ${id}`);
      await tx.execute(sql`delete from treasury.cash_documents where company_id = ${id}`);
      await tx.execute(sql`delete from treasury.cash_document_sequences where company_id = ${id}`);
      await tx.execute(sql`delete from treasury.transaction_templates where company_id = ${id}`);
      await tx.execute(sql`delete from treasury.cash_bank_accounts where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.recurring_entry_runs where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.recurring_entry_lines where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.recurring_entries where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.journal_entries where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.journal_number_sequences where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.exchange_rates where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.fiscal_periods where company_id = ${id}`);
      await tx.execute(sql`delete from ledger.accounts where company_id = ${id}`);
      await tx.execute(sql`delete from partners.partners where company_id = ${id}`);
    });
    await db.db.execute(sql`delete from platform.companies where id = ${id}`);
  }
  await db.db.execute(sql`delete from platform.users where id = ${userId}`);
  await ctx.app.close();
}

/** platform.companies мөр шууд оруулж COMPANY_CREATED event-ийг emit хийнэ (platform-ын урсгалыг дуурайна) */
export async function createCompany(
  ctx: LedgerTestContext,
  opts: { startYear: number; fiscalYearStartMonth: number; name?: string },
): Promise<string> {
  const id = randomUUID();
  const reg = String(Math.floor(1000000 + Math.random() * 8999999));
  await ctx.db.db.execute(
    sql`insert into platform.companies (id, name, registration_number, fiscal_year_start_month) values (${id}, ${opts.name ?? 'Тест ХХК'}, ${reg}, ${opts.fiscalYearStartMonth})`,
  );
  ctx.companies.push(id);
  const event: CompanyCreatedEvent = {
    companyId: id,
    createdByUserId: ctx.userId,
    startYear: opts.startYear,
    fiscalYearStartMonth: opts.fiscalYearStartMonth,
  };
  await ctx.events.emitAsync(COMPANY_CREATED, event);
  return id;
}

/** Компанийн нэрийн өмнөөс HTTP хүсэлт илгээх туслах */
export function client(ctx: LedgerTestContext, companyId: string, role = 'owner') {
  const server = ctx.app.getHttpServer();
  const h = { 'x-test-user': ctx.userId, 'x-company-id': companyId, 'x-test-role': role };
  return {
    get: (path: string) => request(server).get(`/api${path}`).set(h),
    post: (path: string, body?: object) => request(server).post(`/api${path}`).set(h).send(body ?? {}),
    put: (path: string, body: object) => request(server).put(`/api${path}`).set(h).send(body),
    patch: (path: string, body: object) => request(server).patch(`/api${path}`).set(h).send(body),
    del: (path: string) => request(server).delete(`/api${path}`).set(h),
  };
}
export type Client = ReturnType<typeof client>;

export interface AccountDto {
  id: string;
  code: string;
  name: string;
  type: string;
  normalBalance: string;
  parentId: string | null;
  isGroup: boolean;
  isActive: boolean;
}

/** Дансны кодоор id олох */
export async function accountIds(api: Client): Promise<(code: string) => string> {
  const res = await api.get('/ledger/accounts').expect(200);
  const map = new Map((res.body as AccountDto[]).map((a) => [a.code, a.id]));
  return (code: string) => {
    const id = map.get(code);
    if (!id) throw new Error(`No account ${code}`);
    return id;
  };
}

export const line = (accountId: string, debit: string, credit: string, description?: string, partnerId?: string | null) => ({
  accountId,
  debit,
  credit,
  ...(description ? { description } : {}),
  ...(partnerId !== undefined ? { partnerId } : {}),
});

/**
 * Тестийн харилцагч шууд DB-д оруулна (partners модулиас хамаарахгүй). Буцаах: partner id.
 */
export async function createPartner(
  ctx: LedgerTestContext,
  companyId: string,
  opts: { name: string; registrationNumber?: string | null; isActive?: boolean },
): Promise<string> {
  const id = randomUUID();
  const code = `Т-${id.slice(0, 8)}`;
  await ctx.db.withTenant(companyId, (tx) =>
    tx.execute(
      sql`insert into partners.partners (id, company_id, code, type, name, registration_number, is_active) values (${id}, ${companyId}, ${code}, 'organization', ${opts.name}, ${opts.registrationNumber ?? null}, ${opts.isActive ?? true})`,
    ),
  );
  return id;
}
