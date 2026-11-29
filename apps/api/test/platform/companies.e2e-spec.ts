import { adminClient, createCompany, createTestApp, prepareTestDb, registerUser } from './helpers';
import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CompanySummary, MeResponse } from '@sanhuu/shared';
import type { Client } from 'pg';
import request from 'supertest';
import { COMPANY_CREATED, type CompanyCreatedEvent } from '../../src/common/events';

describe('Platform companies (e2e)', () => {
  let app: INestApplication;
  let admin: Client;
  let events: EventEmitter2;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prepareTestDb();
    app = await createTestApp();
    admin = await adminClient();
    events = app.get(EventEmitter2);
  });

  afterEach(() => events.removeAllListeners(COMPANY_CREATED));

  afterAll(async () => {
    await admin?.end();
    await app?.close();
  });

  it('creates a company with the creator as owner; it shows up in list, get and /auth/me', async () => {
    const s = await registerUser(app, 'owner');
    const auth = { Authorization: `Bearer ${s.accessToken}` };

    const res = await http()
      .post('/api/companies')
      .set(auth)
      .send({ name: '  Санхүү Тест ХХК ', registrationNumber: '6543210', isVatPayer: true, startYear: 2026 })
      .expect(201);
    const created = CompanySummary.parse(res.body);
    expect(created).toMatchObject({
      name: 'Санхүү Тест ХХК',
      registrationNumber: '6543210',
      isVatPayer: true,
      role: 'owner',
    });

    const list = await http().get('/api/companies').set(auth).expect(200);
    expect(list.body).toEqual([created]);

    const one = await http().get(`/api/companies/${created.id}`).set(auth).expect(200);
    expect(one.body).toEqual(created);

    const me = MeResponse.parse((await http().get('/api/auth/me').set(auth).expect(200)).body);
    expect(me.companies).toEqual([created]);

    const { rows } = await admin.query(
      'select role from platform.company_users where company_id = $1 and user_id = $2',
      [created.id, s.user.id],
    );
    expect(rows).toEqual([{ role: 'owner' }]);
  });

  it('emits company.created after commit and awaits the listeners', async () => {
    const s = await registerUser(app, 'event');
    const received: CompanyCreatedEvent[] = [];
    let committedWhenEmitted = false;
    let listenerFinished = false;
    events.on(COMPANY_CREATED, async (payload: CompanyCreatedEvent) => {
      // Өөр холболтоос харагдаж байвал transaction commit хийгдсэн гэсэн үг
      const { rowCount } = await admin.query(
        `select 1 from platform.companies c join platform.company_users cu on cu.company_id = c.id
          where c.id = $1 and cu.role = 'owner'`,
        [payload.companyId],
      );
      committedWhenEmitted = rowCount === 1;
      received.push(payload);
      await new Promise((r) => setTimeout(r, 150));
      listenerFinished = true;
    });

    const company = await createCompany(app, s.accessToken, { startYear: 2025 });

    expect(listenerFinished).toBe(true); // HTTP хариу listener дууссаны дараа ирсэн
    expect(committedWhenEmitted).toBe(true);
    expect(received).toEqual([
      { companyId: company.id, createdByUserId: s.user.id, startYear: 2025, fiscalYearStartMonth: 1 },
    ]);
  });

  it('returns 500 (Mongolian message) when a company.created listener fails', async () => {
    const s = await registerUser(app, 'fail');
    events.on(COMPANY_CREATED, async () => {
      throw new Error('chart of accounts seed failed');
    });
    const res = await http()
      .post('/api/companies')
      .set('Authorization', `Bearer ${s.accessToken}`)
      .send({ name: 'Алдаатай ХХК', registrationNumber: '7654321', startYear: 2026 })
      .expect(500);
    expect(res.body.message).toBe(
      'Компани үүссэн боловч анхны тохиргоог (дансны төлөвлөгөө, тайлант үе) хийхэд алдаа гарлаа',
    );
  });

  it('validates input and requires authentication', async () => {
    const s = await registerUser(app, 'val');
    const auth = { Authorization: `Bearer ${s.accessToken}` };
    const bad = await http()
      .post('/api/companies')
      .set(auth)
      .send({ name: 'Тест', registrationNumber: '12345', startYear: 2026 })
      .expect(400);
    expect(JSON.stringify(bad.body.message)).toContain('Регистрийн дугаар 7 оронтой байна');
    await http().post('/api/companies').set(auth).send({ name: 'Тест', registrationNumber: '1234567' }).expect(400);

    await http().get('/api/companies').expect(401);
    await http().post('/api/companies').send({ name: 'X', registrationNumber: '1234567', startYear: 2026 }).expect(401);
  });

  it("does not expose other users' companies (list / get → 403, bad id → 400)", async () => {
    const a = await registerUser(app, 'a');
    const b = await registerUser(app, 'b');
    const companyA = await createCompany(app, a.accessToken, { name: 'А компани' });
    await createCompany(app, b.accessToken, { name: 'Б компани' });

    const listB = await http().get('/api/companies').set('Authorization', `Bearer ${b.accessToken}`).expect(200);
    expect((listB.body as CompanySummary[]).map((c) => c.name)).toEqual(['Б компани']);

    const res = await http()
      .get(`/api/companies/${companyA.id}`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(403);
    expect(res.body.message).toBe('Энэ компанид хандах эрхгүй байна');

    await http().get('/api/companies/not-a-uuid').set('Authorization', `Bearer ${b.accessToken}`).expect(400);
  });

  it('lists multiple companies sorted by name with the correct role each', async () => {
    const a = await registerUser(app, 'multi');
    const b = await registerUser(app, 'multi2');
    const own = await createCompany(app, a.accessToken, { name: 'Б компани' });
    const foreign = await createCompany(app, b.accessToken, { name: 'А компани' });
    await admin.query(`insert into platform.company_users (company_id, user_id, role) values ($1, $2, 'viewer')`, [
      foreign.id,
      a.user.id,
    ]);
    const list = await http().get('/api/companies').set('Authorization', `Bearer ${a.accessToken}`).expect(200);
    expect((list.body as CompanySummary[]).map((c) => [c.id, c.role])).toEqual([
      [foreign.id, 'viewer'],
      [own.id, 'owner'],
    ]);
  });
});
