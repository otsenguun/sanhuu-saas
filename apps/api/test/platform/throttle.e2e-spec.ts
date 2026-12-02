import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import request from 'supertest';
import {
  adminClient,
  createTestApp,
  prepareTestDb,
  registerUser,
  uniqueEmail,
} from './helpers';

/**
 * Нэвтрэлт/бүртгэлийн rate limit (AuthThrottleService). NODE_ENV=test үед хязгаар анхдагчаар идэвхгүй тул
 * тест бүр env-ээр тохируулна. Хязгаар audit_log-оос тоолдог тул тест бүрийн өмнө холбогдох мөрийг (admin) устгана.
 */
describe('Platform auth throttle (e2e)', () => {
  let app: INestApplication;
  let admin: Client;
  const http = () => request(app.getHttpServer());
  const ENV_KEYS = [
    'AUTH_MAX_FAILS_PER_EMAIL',
    'AUTH_MAX_FAILS_PER_IP',
    'AUTH_MAX_REGISTERS_PER_IP',
  ];

  beforeAll(async () => {
    prepareTestDb();
    app = await createTestApp();
    admin = await adminClient();
  });

  beforeEach(async () => {
    await admin.query(
      `delete from platform.audit_log where action in ('auth.login_failed', 'auth.register')`,
    );
  });

  afterEach(() => {
    for (const k of ENV_KEYS) delete process.env[k];
  });

  afterAll(async () => {
    await admin?.end();
    await app?.close();
  });

  const login = (email: string, password: string) =>
    http().post('/api/auth/login').send({ email, password });
  const failedCount = async (email: string) =>
    Number(
      (
        await admin.query(
          `select count(*) from platform.audit_log where action = 'auth.login_failed' and meta->>'email' = $1`,
          [email],
        )
      ).rows[0].count,
    );

  it('нэг имэйлд хязгаараас хэтэрвэл зөв нууц үгтэй ч 429; цонх өнгөрөхөд нээгдэнэ', async () => {
    const u = await registerUser(app, 'thr-email');
    const other = await registerUser(app, 'thr-other');
    process.env.AUTH_MAX_FAILS_PER_EMAIL = '3';

    for (let i = 0; i < 3; i++)
      await login(u.email, 'buruu-nuuts-ug').expect(401);
    const blocked = await login(u.email, u.password).expect(429);
    expect(blocked.body.message).toMatch(/минутын дараа дахин оролдоно уу/);
    // Хаагдсан оролдлогыг тоолохгүй
    await login(u.email, 'buruu-nuuts-ug').expect(429);
    expect(await failedCount(u.email)).toBe(3);
    // Өөр бүртгэл (нэг IP) хэвийн
    await login(other.email, other.password).expect(200);

    // Цонх (15 мин) өнгөрснийг дуурайна
    await admin.query(
      `update platform.audit_log set created_at = created_at - interval '16 minutes'
        where action = 'auth.login_failed' and meta->>'email' = $1`,
      [u.email],
    );
    await login(u.email, u.password).expect(200);
  });

  it('байхгүй имэйлийн буруу оролдлогыг ч тоолно (имэйл таахаас сэргийлнэ)', async () => {
    process.env.AUTH_MAX_FAILS_PER_EMAIL = '2';
    const ghost = uniqueEmail('thr-ghost');
    await login(ghost, 'x').expect(401);
    await login(ghost.toUpperCase(), 'x').expect(401);
    await login(ghost, 'x').expect(429);
  });

  it('нэг IP-ээс олон бүртгэлд буруу оролдлого (credential stuffing) → 429', async () => {
    const victim = await registerUser(app, 'thr-victim');
    process.env.AUTH_MAX_FAILS_PER_IP = '4';
    for (let i = 0; i < 4; i++)
      await login(uniqueEmail('thr-spray'), 'x').expect(401);
    const res = await login(victim.email, victim.password).expect(429);
    expect(res.body.message).toMatch(/сүлжээнээс/);
  });

  it('нэг IP-ээс цагт хэт олон бүртгэл → 429, бүртгэл audit-д бичигдэнэ', async () => {
    process.env.AUTH_MAX_REGISTERS_PER_IP = '2';
    const reg = () =>
      http()
        .post('/api/auth/register')
        .send({
          email: uniqueEmail('thr-reg'),
          password: 'Nuuts-Ug-123',
          fullName: 'Тест',
        });
    await reg().expect(201);
    await reg().expect(201);
    await reg().expect(429);
    const { rows } = await admin.query(
      `select count(*) from platform.audit_log where action = 'auth.register'`,
    );
    expect(Number(rows[0].count)).toBe(2);
  });
});
