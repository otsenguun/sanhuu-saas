import {
  adminClient,
  createTestApp,
  prepareTestDb,
  refreshCookieOf,
  registerUser,
  TEST_JWT_SECRET,
  type TestSession,
} from './helpers';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { MFA_MAX_FAILED_ATTEMPTS, type AuthResponse, type MeResponse, type MfaChallenge, type MfaSetup } from '@sanhuu/shared';
import type { Client } from 'pg';
import request from 'supertest';
import { MfaService } from '../../src/platform/auth/mfa.service';
import { base32Decode, hotp, stepAt } from '../../src/platform/auth/totp';

describe('Platform 2FA (e2e)', () => {
  let app: INestApplication;
  let admin: Client;
  let mfa: MfaService;
  let clock = Date.now();
  const http = () => request(app.getHttpServer());
  const code = (secret: string, offsetSteps = 0) => hotp(base32Decode(secret), stepAt(clock) + offsetSteps, 6);
  const tick = () => (clock += 30_000);

  beforeAll(async () => {
    prepareTestDb();
    app = await createTestApp();
    admin = await adminClient();
    mfa = app.get(MfaService);
    mfa.now = () => clock;
  });
  afterAll(async () => {
    await admin?.end();
    await app?.close();
  });

  const bearer = (s: TestSession) => ({ Authorization: `Bearer ${s.accessToken}` });
  const auditActions = async (userId: string) =>
    (await admin.query<{ action: string }>('select action from platform.audit_log where user_id = $1', [userId])).rows.map(
      (r) => r.action,
    );

  async function enabled(): Promise<{ s: TestSession; secret: string; recovery: string[] }> {
    const s = await registerUser(app, 'mfa');
    const setup = (await http().post('/api/auth/mfa/setup').set(bearer(s)).expect(200)).body as MfaSetup;
    const res = await http().post('/api/auth/mfa/enable').set(bearer(s)).send({ code: code(setup.secret) }).expect(200);
    tick();
    tick(); // enable-ийн алхмыг (ба ±1 цонхны хуучин алхмыг) дахин ашиглахгүй
    return { s, secret: setup.secret, recovery: res.body.recoveryCodes };
  }
  const login = (s: TestSession) => http().post('/api/auth/login').send({ email: s.email, password: s.password });
  const loginToken = async (s: TestSession) => (await login(s).expect(200)).body.mfaToken as string;

  it('setup -> enable -> login challenge (cookie-гүй) -> /login/mfa cookie', async () => {
    const s = await registerUser(app, 'mfa');
    const setup = (await http().post('/api/auth/mfa/setup').set(bearer(s)).expect(200)).body as MfaSetup;
    expect(setup.otpauthUrl).toContain(`otpauth://totp/Sanhuu:${encodeURIComponent(s.email)}?secret=${setup.secret}`);
    const { rows } = await admin.query('select totp_secret_enc from platform.users where id = $1', [s.user.id]);
    expect(rows[0].totp_secret_enc).toMatch(/^v1\./);
    expect(rows[0].totp_secret_enc).not.toContain(setup.secret);
    expect((await http().get('/api/auth/mfa').set(bearer(s)).expect(200)).body.enabled).toBe(false);
    await http().post('/api/auth/mfa/enable').set(bearer(s)).send({ code: '000000' }).expect(400);
    const en = await http().post('/api/auth/mfa/enable').set(bearer(s)).send({ code: code(setup.secret) }).expect(200);
    expect(en.body.recoveryCodes).toHaveLength(10);
    expect(((await http().get('/api/auth/me').set(bearer(s)).expect(200)).body as MeResponse).mfaEnabled).toBe(true);
    expect((await http().get('/api/auth/mfa').set(bearer(s))).body).toMatchObject({ enabled: true, recoveryCodesRemaining: 10 });
    await http().post('/api/auth/mfa/setup').set(bearer(s)).expect(409);

    tick();
    const l = await login(s).expect(200);
    expect(l.get('Set-Cookie')).toBeUndefined();
    expect((l.body as MfaChallenge).mfaRequired).toBe(true);
    const r = await http().post('/api/auth/login/mfa').send({ mfaToken: l.body.mfaToken, code: code(setup.secret) }).expect(200);
    expect(refreshCookieOf(r)).toBeDefined();
    expect((r.body as AuthResponse).user.id).toBe(s.user.id);
    expect(await auditActions(s.user.id)).toEqual(expect.arrayContaining(['auth.mfa_enabled', 'auth.login', 'auth.mfa_failed']));
  });

  it('wrong code 401, replay rejected, ±1 window', async () => {
    const { s, secret } = await enabled();
    await http().post('/api/auth/login/mfa').send({ mfaToken: await loginToken(s), code: '123456' }).expect(401);
    await http().post('/api/auth/login/mfa').send({ mfaToken: await loginToken(s), code: code(secret, -1) }).expect(200);
    await http().post('/api/auth/login/mfa').send({ mfaToken: await loginToken(s), code: code(secret, -1) }).expect(401);
    await http().post('/api/auth/login/mfa').send({ mfaToken: await loginToken(s), code: code(secret, -2) }).expect(401);
    await http().post('/api/auth/login/mfa').send({ mfaToken: await loginToken(s), code: code(secret, 1) }).expect(200);
  });

  it('сэргээх код яг нэг удаа', async () => {
    const { s, recovery } = await enabled();
    const c = recovery[0].toUpperCase().replace('-', ' ');
    await http().post('/api/auth/login/mfa').send({ mfaToken: await loginToken(s), code: c }).expect(200);
    await http().post('/api/auth/login/mfa').send({ mfaToken: await loginToken(s), code: recovery[0] }).expect(401);
    expect((await http().get('/api/auth/mfa').set(bearer(s))).body.recoveryCodesRemaining).toBe(9);
    expect(await auditActions(s.user.id)).toContain('auth.mfa_recovery_used');
  });

  it('5 буруу код -> 429 (зөв кодтой ч)', async () => {
    const { s, secret } = await enabled();
    const mfaToken = await loginToken(s);
    for (let i = 0; i < MFA_MAX_FAILED_ATTEMPTS; i++) {
      await http().post('/api/auth/login/mfa').send({ mfaToken, code: '111111' }).expect(401);
    }
    await http().post('/api/auth/login/mfa').send({ mfaToken, code: code(secret) }).expect(429);
    const { rows } = await admin.query('select mfa_failed_count, mfa_locked_until from platform.users where id = $1', [s.user.id]);
    expect(rows[0].mfa_failed_count).toBe(0);
    expect(rows[0].mfa_locked_until).not.toBeNull();
  });

  it('disable: нууц үг + код; recovery-codes: зөвхөн TOTP', async () => {
    const { s, secret, recovery } = await enabled();
    await http().post('/api/auth/mfa/recovery-codes').set(bearer(s)).send({ code: recovery[0] }).expect(400);
    const regen = await http().post('/api/auth/mfa/recovery-codes').set(bearer(s)).send({ code: code(secret) }).expect(200);
    expect(regen.body.recoveryCodes).toHaveLength(10);
    tick();
    await http().post('/api/auth/mfa/disable').set(bearer(s)).send({ password: 'buruu-nuuts-ug', code: code(secret) }).expect(400);
    await http().post('/api/auth/mfa/disable').set(bearer(s)).send({ password: s.password, code: '000000' }).expect(400);
    await http().post('/api/auth/mfa/disable').set(bearer(s)).send({ password: s.password, code: code(secret) }).expect(204);
    expect((await http().get('/api/auth/me').set(bearer(s))).body.mfaEnabled).toBe(false);
    const { rows } = await admin.query('select totp_secret_enc, totp_enabled_at from platform.users where id = $1', [s.user.id]);
    expect(rows[0]).toEqual({ totp_secret_enc: null, totp_enabled_at: null });
    expect((await admin.query('select 1 from platform.mfa_recovery_codes where user_id = $1', [s.user.id])).rowCount).toBe(0);
    expect((await login(s).expect(200)).body.accessToken).toBeDefined();
    expect(await auditActions(s.user.id)).toEqual(
      expect.arrayContaining(['auth.mfa_disabled', 'auth.mfa_recovery_regenerated']),
    );
  });

  it('токен андуурал: mfaToken AuthGuard-д, access token /login/mfa-д ажиллахгүй', async () => {
    const { s, secret } = await enabled();
    const mfaToken = await loginToken(s);
    await http().get('/api/auth/me').set('Authorization', `Bearer ${mfaToken}`).expect(401);
    await http().post('/api/auth/login/mfa').send({ mfaToken: s.accessToken, code: code(secret) }).expect(401);
    const forged = await new JwtService({ secret: TEST_JWT_SECRET }).signAsync(
      { sub: s.user.id, typ: 'mfa' },
      { expiresIn: 60 },
    );
    await http().post('/api/auth/login/mfa').send({ mfaToken: forged, code: code(secret) }).expect(401);
  });

  it('login амжилтгүй -> audit loginFailed, 2FA-гүй login -> loginSuccess', async () => {
    const s = await registerUser(app, 'plain');
    await http().post('/api/auth/login').send({ email: s.email, password: 'buruu-nuuts-ug' }).expect(401);
    await login(s).expect(200);
    expect(await auditActions(s.user.id)).toEqual(expect.arrayContaining(['auth.login_failed', 'auth.login']));
    const { rows } = await admin.query(
      "select meta from platform.audit_log where user_id = $1 and action = 'auth.login_failed'",
      [s.user.id],
    );
    expect(JSON.stringify(rows[0].meta)).not.toContain('buruu');
  });
});
