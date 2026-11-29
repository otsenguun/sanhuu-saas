import { adminClient, createCompany, createTestApp, prepareTestDb, registerUser, type TestSession } from './helpers';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import type { CompanySummary } from '@sanhuu/shared';
import type { Client } from 'pg';
import request from 'supertest';
import {
  CurrentCompany,
  CurrentUser,
  TenantScoped,
  type AuthUser,
  type CompanyContext,
} from '../../src/platform/auth/tenant';

/** Зөвхөн тестэд: @TenantScoped() guard-ыг шалгах probe route-ууд */
@Controller('probe')
class ProbeController {
  @Get('any')
  @TenantScoped()
  any(@CurrentUser() user: AuthUser, @CurrentCompany() company: CompanyContext) {
    return { user, company };
  }

  @Get('owner-only')
  @TenantScoped('owner')
  ownerOnly(@CurrentCompany() company: CompanyContext) {
    return company;
  }

  @Get('accountants')
  @TenantScoped('chief_accountant', 'accountant')
  accountants(@CurrentCompany() company: CompanyContext) {
    return company;
  }
}

/** Class түвшний эрх */
@Controller('probe-owner')
@TenantScoped('owner')
class OwnerProbeController {
  @Get()
  get(@CurrentCompany() company: CompanyContext) {
    return company;
  }
}

describe('Tenant guards (e2e)', () => {
  let app: INestApplication;
  let admin: Client;
  let owner: TestSession;
  let outsider: TestSession;
  let company: CompanySummary;
  const http = () => request(app.getHttpServer());
  const as = (s: TestSession, companyId?: string) => {
    const h: Record<string, string> = { Authorization: `Bearer ${s.accessToken}` };
    if (companyId !== undefined) h['X-Company-Id'] = companyId;
    return h;
  };

  beforeAll(async () => {
    prepareTestDb();
    app = await createTestApp({ controllers: [ProbeController, OwnerProbeController] });
    admin = await adminClient();
    owner = await registerUser(app, 'tg-owner');
    outsider = await registerUser(app, 'tg-outsider');
    company = await createCompany(app, owner.accessToken);
  });

  afterAll(async () => {
    await admin?.end();
    await app?.close();
  });

  it('member gets req.user and req.company (role from company_users)', async () => {
    const res = await http().get('/api/probe/any').set(as(owner, company.id)).expect(200);
    expect(res.body).toEqual({
      user: { id: owner.user.id, email: owner.email },
      company: { id: company.id, role: 'owner' },
    });
  });

  it('normalizes an upper-case company id', async () => {
    const res = await http().get('/api/probe/any').set(as(owner, company.id.toUpperCase())).expect(200);
    expect(res.body.company.id).toBe(company.id);
  });

  it('non-member gets 403', async () => {
    const res = await http().get('/api/probe/any').set(as(outsider, company.id)).expect(403);
    expect(res.body.message).toBe('Энэ компанид хандах эрхгүй байна');
    await http().get('/api/probe/owner-only').set(as(outsider, company.id)).expect(403);
  });

  it('missing header → 403, malformed → 400, unknown company → 403', async () => {
    const missing = await http().get('/api/probe/any').set(as(owner)).expect(403);
    expect(missing.body.message).toBe('X-Company-Id шаардлагатай');
    const bad = await http().get('/api/probe/any').set(as(owner, 'abc')).expect(400);
    expect(bad.body.message).toBe('X-Company-Id буруу байна');
    await http().get('/api/probe/any').set(as(owner, "1' or '1'='1")).expect(400);
    await http().get('/api/probe/any').set(as(owner, '00000000-0000-4000-8000-000000000000')).expect(403);
  });

  it('unauthenticated → 401 before the company check', async () => {
    await http().get('/api/probe/any').set('X-Company-Id', company.id).expect(401);
    await http()
      .get('/api/probe/any')
      .set({ Authorization: 'Bearer nope', 'X-Company-Id': company.id })
      .expect(401);
  });

  it('enforces role restrictions (method and class level)', async () => {
    await http().get('/api/probe/owner-only').set(as(owner, company.id)).expect(200);
    const denied = await http().get('/api/probe/accountants').set(as(owner, company.id)).expect(403);
    expect(denied.body.message).toBe('Эрх хүрэлцэхгүй');

    const accountant = await registerUser(app, 'tg-accountant');
    await admin.query(
      `insert into platform.company_users (company_id, user_id, role) values ($1, $2, 'accountant')`,
      [company.id, accountant.user.id],
    );
    const ok = await http().get('/api/probe/accountants').set(as(accountant, company.id)).expect(200);
    expect(ok.body).toEqual({ id: company.id, role: 'accountant' });
    await http().get('/api/probe/any').set(as(accountant, company.id)).expect(200);
    await http().get('/api/probe/owner-only').set(as(accountant, company.id)).expect(403);
    await http().get('/api/probe-owner').set(as(accountant, company.id)).expect(403);
    await http().get('/api/probe-owner').set(as(owner, company.id)).expect(200);

    // эрх өөрчлөгдвөл дараагийн request-д шууд хүчинтэй (JWT-д эрх хадгалдаггүй)
    await admin.query(`update platform.company_users set role = 'viewer' where company_id = $1 and user_id = $2`, [
      company.id,
      accountant.user.id,
    ]);
    await http().get('/api/probe/accountants').set(as(accountant, company.id)).expect(403);
  });
});
