import type { INestApplication } from '@nestjs/common';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import type { AuthResponse, CompanySummary } from '@sanhuu/shared';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Client as PgClient } from 'pg';
import request from 'supertest';
import { DbModule } from '../../src/db/db.module';
import { DbService } from '../../src/db/db.service';
import { EntitlementModule } from '../../src/modules/billing/entitlement.service';
import { DashboardModule } from '../../src/modules/dashboard/dashboard.module';
import { PracticeModule } from '../../src/modules/dashboard/practice.module';
import { InvoicingModule } from '../../src/modules/invoicing/invoicing.module';
import { LedgerModule } from '../../src/modules/ledger/ledger.module';
import { TreasuryModule } from '../../src/modules/treasury/treasury.module';
import { PlatformModule } from '../../src/platform/platform.module';
import { destroyInvoicingTestApp } from '../invoicing/invoicing-test-app';
import type { LedgerTestContext } from '../ledger/ledger-test-app';

/**
 * Practice (нягтлан оффис) e2e: ЖИНХЭНЭ PlatformModule (JWT, guard) + AppModule-тай ижил дарааллаар
 * PracticeModule PlatformModule-аас ӨМНӨ. DB: sanhuu_invoicing_test (бүх schema + RLS).
 */
export interface PracticeTestContext extends LedgerTestContext {
  users: string[];
}
export interface TestUser {
  id: string;
  token: string;
}

export async function createPracticeTestApp(): Promise<PracticeTestContext> {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_invoicing_test';
  if (!/_test(\?|$)/.test(url)) throw new Error(`Practice e2e must run against a *_test database (${url})`);
  process.env.DATABASE_URL = url;
  process.env.JWT_ACCESS_SECRET = 'practice-e2e-test-secret-0123456789abcdef';
  process.env.JWT_ACCESS_TTL = '15m';
  process.env.REFRESH_TTL_DAYS = '30';

  const moduleRef = await Test.createTestingModule({
    imports: [
      EventEmitterModule.forRoot(),
      DbModule,
      PracticeModule, // PlatformModule-аас өмнө (AppModule-тай ижил)
      PlatformModule,
      DashboardModule,
      LedgerModule,
      TreasuryModule,
      InvoicingModule,
      EntitlementModule,
    ],
  }).compile();
  const app: INestApplication = moduleRef.createNestApplication({ logger: ['error'] });
  app.setGlobalPrefix('api');
  await app.init();
  return { app, db: app.get(DbService), events: app.get(EventEmitter2), userId: '', companies: [], users: [] };
}

/** ctx.userId = эхний хэрэглэгч (destroyInvoicingTestApp устгана); бусад хэрэглэгчийг энд устгана */
export async function destroyPracticeTestApp(ctx: PracticeTestContext | undefined): Promise<void> {
  if (!ctx) return;
  for (const id of ctx.companies) {
    await ctx.db.db.execute(sql`delete from billing.subscriptions where company_id = ${id}`);
    await ctx.db.db.execute(sql`delete from platform.company_users where company_id = ${id}`);
  }
  for (const id of ctx.users) await ctx.db.db.execute(sql`delete from platform.refresh_tokens where user_id = ${id}`);
  await destroyInvoicingTestApp(ctx); // компани, tenant өгөгдөл, ctx.userId, app.close
  // бусад хэрэглэгч: тэдний бичилт устсаны дараа (app хаагдсан тул тусдаа холболтоор)
  const others = ctx.users.filter((u) => u !== ctx.userId);
  if (others.length) {
    const pg = new PgClient({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    try {
      await pg.query('delete from platform.users where id = any($1::uuid[])', [others]);
    } finally {
      await pg.end();
    }
  }
}

export async function registerUser(ctx: PracticeTestContext, prefix = 'practice'): Promise<TestUser> {
  const email = `${prefix}.${Date.now()}.${randomBytes(4).toString('hex')}@test.mn`;
  const res = await request(ctx.app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'Nuuts-Ug-123', fullName: 'Тест Хэрэглэгч' })
    .expect(201);
  const body = res.body as AuthResponse;
  ctx.users.push(body.user.id);
  return { id: body.user.id, token: body.accessToken };
}

export async function createCompanyApi(ctx: PracticeTestContext, owner: TestUser, name: string): Promise<string> {
  const res = await request(ctx.app.getHttpServer())
    .post('/api/companies')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name, registrationNumber: String(Math.floor(1000000 + Math.random() * 8999999)), startYear: 2026 })
    .expect(201);
  const id = (res.body as CompanySummary).id;
  ctx.companies.push(id);
  return id;
}

export function api(ctx: PracticeTestContext, user: TestUser | null, companyId?: string) {
  const server = ctx.app.getHttpServer();
  const h: Record<string, string> = {};
  if (user) h.Authorization = `Bearer ${user.token}`;
  if (companyId) h['X-Company-Id'] = companyId;
  return {
    get: (path: string) => request(server).get(`/api${path}`).set(h),
    post: (path: string, body?: object) => request(server).post(`/api${path}`).set(h).send(body ?? {}),
  };
}
