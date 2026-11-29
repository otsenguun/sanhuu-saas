/**
 * Platform e2e тестийн туслах. Энэ файлыг spec файлын ХАМГИЙН ЭХЭНД import хийнэ —
 * DbService үүсэхээс өмнө test DB-ийн env-ийг тохируулна.
 *
 * DB: sanhuu_platform_test. Апп `sanhuu_app` (superuser биш) role-оор холбогдоно.
 * Override: TEST_DATABASE_URL, TEST_DATABASE_ADMIN_URL.
 */
import { execFileSync, execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { INestApplication, Provider, Type } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { REFRESH_COOKIE, type AuthResponse, type CompanySummary, type CreateCompanyInput } from '@sanhuu/shared';
import cookieParser from 'cookie-parser';
import { Client } from 'pg';
import request, { type Response } from 'supertest';
import { DbModule } from '../../src/db/db.module';
import { PlatformModule } from '../../src/platform/platform.module';

export const API_DIR = path.resolve(__dirname, '..', '..');
export const TEST_ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ??
  'postgres://postgres:sanhuu_dev_2026@localhost:5432/sanhuu_platform_test';
export const TEST_APP_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_platform_test';
export const TEST_JWT_SECRET = 'platform-e2e-test-secret-0123456789abcdef';

process.env.DATABASE_URL = TEST_APP_URL;
process.env.DATABASE_ADMIN_URL = TEST_ADMIN_URL;
process.env.JWT_ACCESS_SECRET = TEST_JWT_SECRET;
process.env.JWT_ACCESS_TTL = '15m';
process.env.REFRESH_TTL_DAYS = '30';

jest.setTimeout(60_000);

function run(label: string, fn: () => unknown): void {
  try {
    fn();
  } catch (err) {
    const e = err as { stdout?: Buffer; stderr?: Buffer; message: string };
    throw new Error(`${label} failed: ${e.message}\n${e.stdout?.toString() ?? ''}\n${e.stderr?.toString() ?? ''}`);
  }
}

/** Test DB-д platform schema-г push хийж, `db-setup.mjs` (role, эрх, RLS)-ийг ажиллуулна. Idempotent. */
export function prepareTestDb(): void {
  const env = { ...process.env, DATABASE_ADMIN_URL: TEST_ADMIN_URL };
  run('drizzle-kit push', () =>
    execSync('npx drizzle-kit push --force --config scripts/drizzle.platform.config.ts', {
      cwd: API_DIR,
      env,
      stdio: 'pipe',
    }),
  );
  runDbSetup();
}

/** `node scripts/db-setup.mjs [args]` — stdout-ийг буцаана */
export function runDbSetup(...args: string[]): string {
  let out = '';
  run('db-setup', () => {
    out = execFileSync(process.execPath, ['scripts/db-setup.mjs', ...args], {
      cwd: API_DIR,
      env: { ...process.env, DATABASE_ADMIN_URL: TEST_ADMIN_URL },
      stdio: 'pipe',
    }).toString();
  });
  return out;
}

export async function createTestApp(
  extra: { controllers?: Type<unknown>[]; providers?: Provider[] } = {},
): Promise<INestApplication> {
  // DbService / JwtModule env-ийг import үед биш, instance үүсэх (DI) үед уншина
  const moduleRef = await Test.createTestingModule({
    imports: [EventEmitterModule.forRoot(), DbModule, PlatformModule],
    controllers: extra.controllers ?? [],
    providers: extra.providers ?? [],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  await app.init();
  return app;
}

export async function adminClient(): Promise<Client> {
  const client = new Client({ connectionString: TEST_ADMIN_URL });
  await client.connect();
  return client;
}

export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}.${Date.now()}.${randomBytes(4).toString('hex')}@test.mn`;
}

/** Set-Cookie-оос refresh cookie-г олно */
export function refreshCookieOf(res: Response): { pair: string; value: string; raw: string } | undefined {
  const raw = (res.get('Set-Cookie') ?? []).find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
  if (!raw) return undefined;
  const pair = raw.split(';')[0];
  return { pair, value: decodeURIComponent(pair.slice(REFRESH_COOKIE.length + 1)), raw };
}

export interface TestSession {
  email: string;
  password: string;
  accessToken: string;
  user: AuthResponse['user'];
  /** `sanhuu_rt=...` — Cookie header-т шууд өгнө */
  cookie: string;
}

export async function registerUser(app: INestApplication, prefix = 'user'): Promise<TestSession> {
  const email = uniqueEmail(prefix);
  const password = 'Nuuts-Ug-123';
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password, fullName: 'Тест Хэрэглэгч' })
    .expect(201);
  const body = res.body as AuthResponse;
  return { email, password, accessToken: body.accessToken, user: body.user, cookie: refreshCookieOf(res)!.pair };
}

export async function createCompany(
  app: INestApplication,
  accessToken: string,
  input: Partial<CreateCompanyInput> = {},
): Promise<CompanySummary> {
  const res = await request(app.getHttpServer())
    .post('/api/companies')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name: 'Тест ХХК', registrationNumber: '1234567', startYear: 2026, ...input })
    .expect(201);
  return res.body as CompanySummary;
}
