import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  type INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { RegistryLookupResult } from '@sanhuu/shared';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { DbModule } from '../../src/db/db.module';
import { DbService } from '../../src/db/db.service';
import { PartnersModule } from '../../src/modules/partners/partners.module';
import { RegistryLookupClient } from '../../src/modules/partners/registry/registry-lookup.client';
import * as tenant from '../../src/platform/auth/tenant';

/**
 * Partners e2e тестийн суурь. Platform-ын жинхэнэ guard-ын оронд test header-ээр (x-test-user, x-company-id,
 * x-test-role) ажилладаг хуурамч guard; регистрийн гадны сервисийн оронд `FakeRegistryClient`.
 * Зөвхөн *_test DB дээр ажиллана; үүсгэсэн компаниудын өгөгдлийг төгсгөлд нь устгана.
 */
const ROLES_KEY: string = (tenant as { ROLES_KEY?: string }).ROLES_KEY ?? 'tenant_roles';

class FakeAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const id = req.header('x-test-user');
    if (!id) throw new UnauthorizedException();
    req.user = { id, email: 'partners-test@local' };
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

/** Гадны регистрийн сервисийг дуурайна: `registry`-д байвал олдсон, `failing`-д байвал алдаа шиднэ */
export class FakeRegistryClient extends RegistryLookupClient {
  readonly calls: string[] = [];
  readonly registry = new Map<string, { name: string; isVatPayer: boolean; isCityTaxPayer: boolean }>();
  readonly failing = new Set<string>();

  async lookup(regNo: string): Promise<RegistryLookupResult> {
    this.calls.push(regNo);
    if (this.failing.has(regNo)) throw new Error('registry unavailable');
    const hit = this.registry.get(regNo);
    return hit
      ? { found: true, registrationNumber: regNo, ...hit }
      : { found: false, registrationNumber: regNo, name: null, isVatPayer: null, isCityTaxPayer: null };
  }
}

export interface PartnersTestContext {
  app: INestApplication;
  db: DbService;
  registry: FakeRegistryClient;
  userId: string;
  /** Үүсгэсэн компаниуд — төгсгөлд цэвэрлэнэ */
  companies: string[];
}

export async function createPartnersTestApp(): Promise<PartnersTestContext> {
  // Анхдагч: RLS идэвхтэй sanhuu_app role-оор partners test DB. Override: TEST_DATABASE_URL.
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_partners_test';
  process.env.DATABASE_URL = url;
  if (!/_test(\?|$)/.test(url)) {
    throw new Error(`Partners e2e tests must run against a *_test database (DATABASE_URL=${url || '<unset>'})`);
  }

  const registry = new FakeRegistryClient();
  const moduleRef = await Test.createTestingModule({ imports: [DbModule, PartnersModule] })
    .overrideGuard(tenant.AuthGuard)
    .useValue(new FakeAuthGuard())
    .overrideGuard(tenant.CompanyGuard)
    .useValue(new FakeCompanyGuard())
    .overrideProvider(RegistryLookupClient)
    .useValue(registry)
    .compile();

  const app = moduleRef.createNestApplication({ logger: ['error'] });
  app.setGlobalPrefix('api');
  await app.init();

  const db = app.get(DbService);
  const userId = randomUUID();
  await db.db.execute(
    sql`insert into platform.users (id, email, password_hash, full_name) values (${userId}, ${`partners-${userId}@test.local`}, 'x', 'Partners Test')`,
  );
  return { app, db, registry, userId, companies: [] };
}

/** Энэ тестийн үүсгэсэн компаниудын бүх өгөгдлийг устгаж, app-ийг хаана */
export async function destroyPartnersTestApp(ctx: PartnersTestContext | undefined): Promise<void> {
  if (!ctx) return;
  const { db, companies, userId } = ctx;
  for (const id of companies) {
    // RLS идэвхтэй (sanhuu_app role) үед ч ажиллахын тулд tenant тохируулна
    await db.withTenant(id, async (tx) => {
      await tx.execute(sql`delete from partners.partners where company_id = ${id}`);
      await tx.execute(sql`delete from partners.partner_code_sequences where company_id = ${id}`);
    });
    await db.db.execute(sql`delete from platform.companies where id = ${id}`);
  }
  await db.db.execute(sql`delete from platform.users where id = ${userId}`);
  await ctx.app.close();
}

/** platform.companies мөр шууд оруулна */
export async function createCompany(ctx: PartnersTestContext, name = 'Тест ХХК'): Promise<string> {
  const id = randomUUID();
  const reg = String(Math.floor(1000000 + Math.random() * 8999999));
  await ctx.db.db.execute(
    sql`insert into platform.companies (id, name, registration_number, fiscal_year_start_month) values (${id}, ${name}, ${reg}, 1)`,
  );
  ctx.companies.push(id);
  return id;
}

/** Компанийн нэрийн өмнөөс HTTP хүсэлт илгээх туслах */
export function client(ctx: PartnersTestContext, companyId: string, role = 'owner') {
  const server = ctx.app.getHttpServer();
  const h = { 'x-test-user': ctx.userId, 'x-company-id': companyId, 'x-test-role': role };
  return {
    get: (path: string) => request(server).get(`/api${path}`).set(h),
    post: (path: string, body?: object) => request(server).post(`/api${path}`).set(h).send(body ?? {}),
    patch: (path: string, body: object) => request(server).patch(`/api${path}`).set(h).send(body),
  };
}
export type Client = ReturnType<typeof client>;

export interface PartnerDto {
  bankAccounts?: string[];
  id: string;
  code: string;
  type: 'organization' | 'individual';
  name: string;
  registrationNumber: string | null;
  isVatPayer: boolean;
  isCustomer: boolean;
  isSupplier: boolean;
  phone: string | null;
  email: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface PageDto<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
