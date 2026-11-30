import { BadRequestException, Controller, Get, type INestApplication, Param, Post } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import type { AuthResponse, CompanyRole } from '@sanhuu/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { DbModule } from '../../src/db/db.module';
import { DbService } from '../../src/db/db.service';
import { TenantScoped } from '../../src/platform/auth/tenant';
import { PlatformModule } from '../../src/platform/platform.module';

const APP_URL = 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_members_test';
const ADMIN_URL = 'postgres://postgres:sanhuu_dev_2026@localhost:5432/sanhuu_members_test';

/** Бусад модулийн tenant endpoint-ийг дуурайна */
@Controller('probe')
class ProbeController {
  @Get()
  @TenantScoped()
  read() {
    return { ok: true };
  }
  @Post('fail')
  @TenantScoped()
  fail() {
    throw new BadRequestException('Буруу');
  }
  @Post('make')
  @TenantScoped()
  make() {
    return { id: 'made-1' };
  }
  @Post(':id/act')
  @TenantScoped()
  act(@Param('id') id: string) {
    return { ok: true, id };
  }
}

export interface Ctx {
  app: INestApplication;
  db: DbService;
  admin: Pool;
  users: string[];
  companies: string[];
}
export interface TestUser {
  id: string;
  email: string;
  token: string;
}

export async function createApp(): Promise<Ctx> {
  const url = process.env.TEST_DATABASE_URL ?? APP_URL;
  if (!/_test(\?|$)/.test(url)) throw new Error('members e2e must run against a *_test database');
  process.env.DATABASE_URL = url;
  process.env.JWT_ACCESS_SECRET = 'members-e2e-test-secret-0123456789abcdef';
  process.env.JWT_ACCESS_TTL = '15m';
  process.env.REFRESH_TTL_DAYS = '30';
  const moduleRef = await Test.createTestingModule({
    imports: [EventEmitterModule.forRoot(), DbModule, PlatformModule],
    controllers: [ProbeController],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: ['error'] });
  app.setGlobalPrefix('api');
  await app.init();
  return { app, db: moduleRef.get(DbService), admin: new Pool({ connectionString: ADMIN_URL }), users: [], companies: [] };
}

/** Админ role-оор цэвэрлэнэ (апп role audit_log устгаж чадахгүй) */
export async function destroyApp(ctx: Ctx | undefined): Promise<void> {
  if (!ctx) return;
  const { admin, companies, users } = ctx;
  for (const id of companies) {
    await admin.query('delete from platform.audit_log where company_id = $1', [id]);
    await admin.query('delete from billing.subscriptions where company_id = $1', [id]);
    await admin.query('delete from platform.company_invitations where company_id = $1', [id]);
    await admin.query('delete from platform.company_users where company_id = $1', [id]);
    await admin.query('delete from platform.companies where id = $1', [id]);
  }
  for (const id of users) {
    await admin.query('delete from platform.audit_log where user_id = $1', [id]);
    await admin.query('delete from platform.company_invitations where invited_by = $1 or accepted_by = $1', [id]);
    await admin.query('delete from platform.refresh_tokens where user_id = $1', [id]);
    await admin.query('delete from platform.users where id = $1', [id]);
  }
  await admin.end();
  await ctx.app.close();
}

export async function registerUser(ctx: Ctx, email?: string): Promise<TestUser> {
  const e = email ?? `members.${Date.now()}.${randomBytes(4).toString('hex')}@test.mn`;
  const res = await request(ctx.app.getHttpServer())
    .post('/api/auth/register')
    .send({ email: e, password: 'Nuuts-Ug-123', fullName: 'Тест Хэрэглэгч' })
    .expect(201);
  const body = res.body as AuthResponse;
  ctx.users.push(body.user.id);
  return { id: body.user.id, email: e.toLowerCase(), token: body.accessToken };
}

export async function createCompany(ctx: Ctx, owner: TestUser): Promise<string> {
  const id = randomUUID();
  await ctx.admin.query(
    `insert into platform.companies (id, name, registration_number) values ($1, 'Гишүүдийн ХХК', '1234567')`,
    [id],
  );
  await ctx.admin.query(`insert into platform.company_users (company_id, user_id, role) values ($1, $2, 'owner')`, [
    id,
    owner.id,
  ]);
  ctx.companies.push(id);
  return id;
}

export async function addMember(ctx: Ctx, companyId: string, user: TestUser, role: CompanyRole) {
  await ctx.admin.query(`insert into platform.company_users (company_id, user_id, role) values ($1, $2, $3)`, [
    companyId,
    user.id,
    role,
  ]);
}

export function api(ctx: Ctx, user: TestUser | null, companyId?: string) {
  const server = ctx.app.getHttpServer();
  const h: Record<string, string> = {};
  if (user) h.Authorization = `Bearer ${user.token}`;
  if (companyId) h['X-Company-Id'] = companyId;
  return {
    get: (p: string) => request(server).get(`/api${p}`).set(h),
    post: (p: string, body?: object) => request(server).post(`/api${p}`).set(h).send(body ?? {}),
    patch: (p: string, body?: object) => request(server).patch(`/api${p}`).set(h).send(body ?? {}),
    del: (p: string) => request(server).delete(`/api${p}`).set(h),
  };
}
