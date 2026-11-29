import {
  adminClient,
  createTestApp,
  prepareTestDb,
  refreshCookieOf,
  registerUser,
  TEST_JWT_SECRET,
  uniqueEmail,
} from './helpers';
import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthResponse, MeResponse, REFRESH_COOKIE } from '@sanhuu/shared';
import type { Client } from 'pg';
import request from 'supertest';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

describe('Platform auth (e2e)', () => {
  let app: INestApplication;
  let admin: Client;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prepareTestDb();
    app = await createTestApp();
    admin = await adminClient();
  });

  afterAll(async () => {
    await admin?.end();
    await app?.close();
  });

  async function tokenRows(userId: string) {
    const { rows } = await admin.query<{ token_hash: string; revoked_at: Date | null; expires_at: Date }>(
      'select token_hash, revoked_at, expires_at from platform.refresh_tokens where user_id = $1 order by created_at',
      [userId],
    );
    return rows;
  }

  describe('register', () => {
    it('creates a user, returns access token + httpOnly refresh cookie, stores only hashes', async () => {
      const email = uniqueEmail('mixed.case');
      const res = await http()
        .post('/api/auth/register')
        .send({ email: email.toUpperCase(), password: 'Nuuts-Ug-123', fullName: 'Бат Эрдэнэ' })
        .expect(201);

      const body = AuthResponse.parse(res.body);
      expect(body.user.email).toBe(email);
      expect(body.user.fullName).toBe('Бат Эрдэнэ');

      const cookie = refreshCookieOf(res)!;
      expect(cookie).toBeDefined();
      expect(cookie.raw).toMatch(/HttpOnly/i);
      expect(cookie.raw).toMatch(/SameSite=Lax/i);
      expect(cookie.raw).toMatch(/Path=\/api\/auth/);
      expect(cookie.raw).not.toMatch(/Secure/i);
      const expires = new Date(/Expires=([^;]+)/i.exec(cookie.raw)![1]).getTime();
      const days = (expires - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(29.9);
      expect(days).toBeLessThanOrEqual(30);

      const { rows: users } = await admin.query('select password_hash from platform.users where id = $1', [
        body.user.id,
      ]);
      expect(users[0].password_hash).toMatch(/^\$argon2id\$/);

      const tokens = await tokenRows(body.user.id);
      expect(tokens).toHaveLength(1);
      expect(tokens[0].token_hash).toBe(sha256(cookie.value));
      expect(tokens[0].token_hash).not.toBe(cookie.value);
      expect(Buffer.from(cookie.value, 'base64url')).toHaveLength(32);
    });

    it('rejects a duplicate email (case-insensitive) with 409', async () => {
      const s = await registerUser(app, 'dup');
      const res = await http()
        .post('/api/auth/register')
        .send({ email: s.email.toUpperCase(), password: 'Busad-Ug-456', fullName: 'Давхар' })
        .expect(409);
      expect(res.body.message).toBe('Энэ имэйл хаягаар бүртгэл аль хэдийн үүссэн байна');
    });

    it('validates input with the shared zod schema (400)', async () => {
      await http()
        .post('/api/auth/register')
        .send({ email: uniqueEmail(), password: 'short', fullName: 'Х' })
        .expect(400);
      await http().post('/api/auth/register').send({ email: 'not-an-email', password: '12345678', fullName: 'Хүн' }).expect(400);
    });
  });

  describe('login', () => {
    it('logs in with correct credentials (email case-insensitive)', async () => {
      const s = await registerUser(app, 'login');
      const res = await http()
        .post('/api/auth/login')
        .send({ email: s.email.toUpperCase(), password: s.password })
        .expect(200);
      const body = AuthResponse.parse(res.body);
      expect(body.user.id).toBe(s.user.id);
      expect(refreshCookieOf(res)).toBeDefined();
    });

    it('returns the same generic 401 for wrong password and unknown email', async () => {
      const s = await registerUser(app, 'login');
      const wrong = await http().post('/api/auth/login').send({ email: s.email, password: 'buruu-nuuts-ug' }).expect(401);
      const unknown = await http()
        .post('/api/auth/login')
        .send({ email: uniqueEmail('nobody'), password: s.password })
        .expect(401);
      expect(wrong.body.message).toBe('Имэйл эсвэл нууц үг буруу байна');
      expect(unknown.body.message).toBe(wrong.body.message);
      expect(refreshCookieOf(wrong)).toBeUndefined();
    });

    it('rejects an inactive user', async () => {
      const s = await registerUser(app, 'inactive');
      await admin.query('update platform.users set is_active = false where id = $1', [s.user.id]);
      await http().post('/api/auth/login').send({ email: s.email, password: s.password }).expect(401);
    });
  });

  describe('me / AuthGuard', () => {
    it('returns the user and (empty) company list', async () => {
      const s = await registerUser(app, 'me');
      const res = await http().get('/api/auth/me').set('Authorization', `Bearer ${s.accessToken}`).expect(200);
      const me = MeResponse.parse(res.body);
      expect(me.user).toEqual(s.user);
      expect(me.companies).toEqual([]);
    });

    it('rejects missing, malformed, foreign-signed and expired tokens with 401', async () => {
      const s = await registerUser(app, 'me');
      await http().get('/api/auth/me').expect(401);
      await http().get('/api/auth/me').set('Authorization', 'Basic abc').expect(401);
      await http().get('/api/auth/me').set('Authorization', 'Bearer not.a.jwt').expect(401);

      const foreign = await new JwtService({ secret: 'some-other-secret-0123456789abcdefghij' }).signAsync({
        sub: s.user.id,
        email: s.email,
      });
      await http().get('/api/auth/me').set('Authorization', `Bearer ${foreign}`).expect(401);

      const expired = await new JwtService({ secret: TEST_JWT_SECRET }).signAsync({
        sub: s.user.id,
        email: s.email,
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      const res = await http().get('/api/auth/me').set('Authorization', `Bearer ${expired}`).expect(401);
      expect(res.body.message).toBe('Нэвтрэлтийн хугацаа дууссан эсвэл токен хүчингүй байна');

      const valid = await new JwtService({ secret: TEST_JWT_SECRET }).signAsync({ sub: s.user.id, email: s.email });
      await http().get('/api/auth/me').set('Authorization', `Bearer ${valid}`).expect(200);
    });
  });

  describe('refresh', () => {
    it('rotates the refresh token: old one revoked, new one issued, new access token works', async () => {
      const s = await registerUser(app, 'rot');
      const res = await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(200);
      const body = AuthResponse.parse(res.body);
      const next = refreshCookieOf(res)!;
      expect(next.pair).not.toBe(s.cookie);
      expect(body.user).toEqual(s.user);

      await http().get('/api/auth/me').set('Authorization', `Bearer ${body.accessToken}`).expect(200);

      const tokens = await tokenRows(s.user.id);
      expect(tokens).toHaveLength(2);
      expect(tokens[0].revoked_at).not.toBeNull();
      expect(tokens[1].revoked_at).toBeNull();
      expect(tokens[1].token_hash).toBe(sha256(next.value));

      // шинэ токеноор дахин rotate хийж болно
      await http().post('/api/auth/refresh').set('Cookie', next.pair).expect(200);
    });

    it('detects reuse of a revoked token and revokes ALL tokens of the user', async () => {
      const s = await registerUser(app, 'reuse');
      // өөр төхөөрөмжийн session
      const other = await http().post('/api/auth/login').send({ email: s.email, password: s.password }).expect(200);
      const otherCookie = refreshCookieOf(other)!.pair;

      const rotated = await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(200);
      const fresh = refreshCookieOf(rotated)!.pair;

      // хуучин (revoke хийгдсэн) токеныг дахин ашиглав → 401 + cookie цэвэрлэнэ
      const reuse = await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(401);
      expect(refreshCookieOf(reuse)?.raw).toMatch(/Expires=Thu, 01 Jan 1970/);

      const tokens = await tokenRows(s.user.id);
      expect(tokens.length).toBe(3);
      expect(tokens.every((t) => t.revoked_at !== null)).toBe(true);

      await http().post('/api/auth/refresh').set('Cookie', fresh).expect(401);
      await http().post('/api/auth/refresh').set('Cookie', otherCookie).expect(401);
    });

    it('rejects missing, unknown and expired tokens (expired is not treated as reuse)', async () => {
      await http().post('/api/auth/refresh').expect(401);
      await http().post('/api/auth/refresh').set('Cookie', `${REFRESH_COOKIE}=garbage-token`).expect(401);

      const s = await registerUser(app, 'exp');
      const other = await http().post('/api/auth/login').send({ email: s.email, password: s.password }).expect(200);
      await admin.query(
        `update platform.refresh_tokens set expires_at = now() - interval '1 minute' where token_hash = $1`,
        [sha256(s.cookie.slice(REFRESH_COOKIE.length + 1))],
      );
      await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(401);
      // бусад session хэвээр
      await http().post('/api/auth/refresh').set('Cookie', refreshCookieOf(other)!.pair).expect(200);
    });

    it('rejects refresh for a deactivated user', async () => {
      const s = await registerUser(app, 'deact');
      await admin.query('update platform.users set is_active = false where id = $1', [s.user.id]);
      await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(401);
    });
  });

  describe('logout', () => {
    it('revokes the refresh token and clears the cookie', async () => {
      const s = await registerUser(app, 'logout');
      const res = await http().post('/api/auth/logout').set('Cookie', s.cookie).expect(204);
      const cleared = refreshCookieOf(res)!;
      expect(cleared.raw).toMatch(/Path=\/api\/auth/);
      expect(cleared.raw).toMatch(/Expires=Thu, 01 Jan 1970/);

      const tokens = await tokenRows(s.user.id);
      expect(tokens.every((t) => t.revoked_at !== null)).toBe(true);
      await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(401);
    });

    it('is a no-op 204 without a cookie', async () => {
      await http().post('/api/auth/logout').expect(204);
    });
  });
});
