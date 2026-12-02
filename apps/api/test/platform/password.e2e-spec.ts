import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import request from 'supertest';
import { MailService } from '../../src/platform/mail/mail.service';
import { adminClient, createTestApp, prepareTestDb, refreshCookieOf, registerUser, uniqueEmail } from './helpers';

describe('Нууц үг сэргээх/солих (e2e)', () => {
  let app: INestApplication;
  let admin: Client;
  let mail: MailService;
  const http = () => request(app.getHttpServer());
  const forgot = (email: string) => http().post('/api/auth/password/forgot').send({ email });
  const reset = (token: string, password = 'Shine-Nuuts-456') =>
    http().post('/api/auth/password/reset').send({ token, password });
  const mailsTo = (email: string) => mail.testOutbox.filter((m) => m.to === email);
  /** Fire-and-forget имэйл ирэхийг хүлээнэ */
  async function waitMail(email: string, n = 1): Promise<string> {
    for (let i = 0; i < 50 && mailsTo(email).length < n; i++) await new Promise((r) => setTimeout(r, 20));
    const m = mailsTo(email)[n - 1];
    expect(m).toBeDefined();
    return m.text;
  }
  const tokenOf = (text: string) => /reset-password\?token=([\w-]+)/.exec(text)![1];
  const login = (email: string, password: string) => http().post('/api/auth/login').send({ email, password });

  beforeAll(async () => {
    prepareTestDb();
    app = await createTestApp();
    admin = await adminClient();
    mail = app.get(MailService);
  });
  afterAll(async () => {
    await admin?.end();
    await app?.close();
  });
  beforeEach(async () => {
    await admin.query(`delete from platform.audit_log where action = 'auth.password_reset_requested'`);
  });
  afterEach(() => {
    delete process.env.AUTH_MAX_RESET_PER_EMAIL;
    delete process.env.AUTH_MAX_RESET_PER_IP;
  });

  it('forgot: үл мэдэгдэх имэйл -> 204, имэйл илгээгдэхгүй', async () => {
    const email = uniqueEmail('ghost');
    await forgot(email).expect(204);
    await new Promise((r) => setTimeout(r, 100));
    expect(mailsTo(email)).toHaveLength(0);
  });

  it('forgot -> reset: нууц үг солигдож, хуучин сесс хүчингүй, token дахин ашиглагдахгүй', async () => {
    const u = await registerUser(app, 'reset');
    await forgot(u.email).expect(204);
    const token = tokenOf(await waitMail(u.email));
    await reset(token).expect(204);
    await login(u.email, u.password).expect(401);
    await login(u.email, 'Shine-Nuuts-456').expect(200);
    await http().post('/api/auth/refresh').set('Cookie', u.cookie).expect(401);
    await reset(token).expect(400);
    await reset('buruu-token').expect(400);
  });

  it('хугацаа дууссан token -> 400', async () => {
    const u = await registerUser(app, 'expired');
    await forgot(u.email).expect(204);
    const token = tokenOf(await waitMail(u.email));
    await admin.query(
      `update platform.password_reset_tokens set expires_at = now() - interval '1 minute' where user_id = $1`,
      [u.user.id],
    );
    await reset(token).expect(400);
  });

  it('хоёр дахь forgot эхний token-ийг хүчингүй болгоно', async () => {
    const u = await registerUser(app, 'twice');
    await forgot(u.email).expect(204);
    const t1 = tokenOf(await waitMail(u.email, 1));
    await forgot(u.email).expect(204);
    const t2 = tokenOf(await waitMail(u.email, 2));
    expect(t2).not.toBe(t1);
    await reset(t1).expect(400);
    await reset(t2).expect(204);
  });

  it('throttle: имэйл болон IP-ээр 429', async () => {
    process.env.AUTH_MAX_RESET_PER_EMAIL = '2';
    const email = uniqueEmail('thr');
    await forgot(email).expect(204);
    await forgot(email).expect(204);
    await forgot(email).expect(429);
    await forgot(uniqueEmail('other')).expect(204);
    delete process.env.AUTH_MAX_RESET_PER_EMAIL;

    process.env.AUTH_MAX_RESET_PER_IP = '2';
    await admin.query(`delete from platform.audit_log where action = 'auth.password_reset_requested'`);
    await forgot(uniqueEmail('ip')).expect(204);
    await forgot(uniqueEmail('ip')).expect(204);
    await forgot(uniqueEmail('ip')).expect(429);
  });

  it('change: буруу одоогийн нууц үг -> 400; амжилттай бол бусад сессийг л хүчингүй болгоно', async () => {
    const u = await registerUser(app, 'change');
    const other = await login(u.email, u.password).expect(200);
    const otherCookie = refreshCookieOf(other)!.pair;
    const change = (cur: string) =>
      http()
        .post('/api/auth/password/change')
        .set('Authorization', `Bearer ${u.accessToken}`)
        .set('Cookie', u.cookie)
        .send({ currentPassword: cur, newPassword: 'Shine-Nuuts-789' });
    await change('buruu-nuuts-ug').expect(400);
    await change(u.password).expect(204);
    await login(u.email, u.password).expect(401);
    await login(u.email, 'Shine-Nuuts-789').expect(200);
    // Одоогийн сесс хүчинтэй хэвээр (эхэлж шалгана: revoke хийгдсэн токеныг дахин ашиглах нь reuse detection ажиллуулна)
    await http().post('/api/auth/refresh').set('Cookie', u.cookie).expect(200);
    await http().post('/api/auth/refresh').set('Cookie', otherCookie).expect(401);
    await waitMail(u.email);
  });
});
