import { adminClient, API_DIR, prepareTestDb, runDbSetup, TEST_ADMIN_URL, TEST_APP_URL } from './helpers';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { DbService } from '../../src/db/db.service';

/**
 * RLS тусгаарлалт: throwaway `rls_probe` schema-д company_id-тай хүснэгт үүсгээд
 * `scripts/db-setup.mjs`-ийг (generic логик) ажиллуулж, `sanhuu_app` role-оор шалгана.
 */
describe('RLS tenant isolation (e2e)', () => {
  const A = randomUUID();
  const B = randomUUID();
  let admin: Client;
  let app: Client;

  /** transaction дотор app.company_id тохируулж fn ажиллуулна (withTenant-тэй адил), дараа нь rollback */
  async function asTenant<T>(companyId: string, fn: (c: Client) => Promise<T>, commit = false): Promise<T> {
    await app.query('begin');
    try {
      await app.query(`select set_config('app.company_id', $1, true)`, [companyId]);
      const result = await fn(app);
      await app.query(commit ? 'commit' : 'rollback');
      return result;
    } catch (err) {
      await app.query('rollback');
      throw err;
    }
  }
  const labels = async (c: Client) =>
    (await c.query<{ label: string }>('select label from rls_probe.items order by label')).rows.map((r) => r.label);

  beforeAll(async () => {
    prepareTestDb();
    admin = await adminClient();
    await admin.query('drop schema if exists rls_probe cascade');
    await admin.query('create schema rls_probe');
    await admin.query(`create table rls_probe.items (
      id serial primary key, company_id uuid not null, label text not null)`);
    await admin.query('create table rls_probe.lookup (id serial primary key, code text not null)');
    await admin.query(`insert into rls_probe.items (company_id, label) values ($1, 'a1'), ($1, 'a2'), ($2, 'b1')`, [
      A,
      B,
    ]);
    await admin.query(`insert into rls_probe.lookup (code) values ('x')`);
  });

  afterAll(async () => {
    await app?.end();
    await admin?.query('drop schema if exists rls_probe cascade');
    await admin?.end();
  });

  it('--check reports an unprotected tenant table before setup', () => {
    let status = 0;
    let stderr = '';
    try {
      execFileSync(process.execPath, ['scripts/db-setup.mjs', '--check'], {
        cwd: API_DIR,
        env: { ...process.env, DATABASE_ADMIN_URL: TEST_ADMIN_URL },
        stdio: 'pipe',
      });
    } catch (err) {
      const e = err as { status: number; stderr: Buffer };
      status = e.status;
      stderr = e.stderr.toString();
    }
    expect(status).toBe(1);
    expect(stderr).toContain('rls_probe.items');
  });

  it('db-setup enables + forces RLS on every company_id table outside platform (idempotent)', async () => {
    const out1 = runDbSetup();
    const out2 = runDbSetup();
    expect(out1).toContain('rls_probe.items');
    expect(out2).toContain('rls_probe.items');
    expect(runDbSetup('--check')).toContain('OK');

    const { rows } = await admin.query<{ rel: string; rls: boolean; forced: boolean }>(
      `select n.nspname || '.' || c.relname as rel, c.relrowsecurity as rls, c.relforcerowsecurity as forced
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname in ('rls_probe', 'platform') order by 1`,
    );
    const byRel = Object.fromEntries(rows.map((r) => [r.rel, r]));
    expect(byRel['rls_probe.items']).toMatchObject({ rls: true, forced: true });
    expect(byRel['rls_probe.lookup']).toMatchObject({ rls: false, forced: false });
    expect(byRel['platform.companies']).toMatchObject({ rls: false });
    expect(byRel['platform.company_users']).toMatchObject({ rls: false });

    const policies = await admin.query(
      `select policyname, cmd, qual, with_check from pg_policies where schemaname = 'rls_probe' and tablename = 'items'`,
    );
    expect(policies.rows).toHaveLength(1);
    expect(policies.rows[0]).toMatchObject({ policyname: 'tenant_isolation', cmd: 'ALL' });
    expect(policies.rows[0].qual).toContain('app.company_id');
    expect(policies.rows[0].with_check).toContain('app.company_id');

    const role = await admin.query(
      `select rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = 'sanhuu_app'`,
    );
    expect(role.rows).toEqual([{ rolsuper: false, rolbypassrls: false, rolcanlogin: true }]);

    app = new Client({ connectionString: TEST_APP_URL });
    await app.connect();
    const who = await app.query('select current_user as u');
    expect(who.rows[0].u).toBe('sanhuu_app');
  });

  it('nothing is visible when app.company_id is not set', async () => {
    expect(await labels(app)).toEqual([]);
    // non-tenant хүснэгт RLS-гүй, эрх нь олгогдсон
    const lookup = await app.query('select code from rls_probe.lookup');
    expect(lookup.rows).toEqual([{ code: 'x' }]);
  });

  it("company A sees only its own rows; B's rows are invisible", async () => {
    expect(await asTenant(A, labels)).toEqual(['a1', 'a2']);
    expect(await asTenant(B, labels)).toEqual(['b1']);
    const explicit = await asTenant(A, (c) => c.query('select * from rls_probe.items where company_id = $1', [B]));
    expect(explicit.rowCount).toBe(0);
  });

  it("company A cannot update or delete B's rows", async () => {
    const upd = await asTenant(A, (c) => c.query(`update rls_probe.items set label = 'hacked' where company_id = $1`, [B]));
    const del = await asTenant(A, (c) => c.query('delete from rls_probe.items where company_id = $1', [B]), true);
    expect(upd.rowCount).toBe(0);
    expect(del.rowCount).toBe(0);
    const check = await admin.query('select label from rls_probe.items where company_id = $1', [B]);
    expect(check.rows).toEqual([{ label: 'b1' }]);
  });

  it("company A cannot insert rows for B or move its rows to B (WITH CHECK)", async () => {
    await expect(
      asTenant(A, (c) => c.query(`insert into rls_probe.items (company_id, label) values ($1, 'evil')`, [B])),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      asTenant(A, (c) => c.query('update rls_probe.items set company_id = $1 where company_id = $2', [B, A])),
    ).rejects.toMatchObject({ code: '42501' });
    // тохиргоогүй үед ч insert хийж чадахгүй
    await expect(
      app.query(`insert into rls_probe.items (company_id, label) values ($1, 'nobody')`, [A]),
    ).rejects.toMatchObject({ code: '42501' });

    await asTenant(A, (c) => c.query(`insert into rls_probe.items (company_id, label) values ($1, 'a3')`, [A]), true);
    const check = await admin.query('select company_id from rls_probe.items where label = $1', ['a3']);
    expect(check.rows).toEqual([{ company_id: A }]);
  });

  it('transaction-local setting does not leak after commit (empty string → nothing visible)', async () => {
    await asTenant(A, async () => null, true);
    const setting = await app.query(`select current_setting('app.company_id', true) as v`);
    expect(setting.rows[0].v === '' || setting.rows[0].v === null).toBe(true);
    expect(await labels(app)).toEqual([]);
  });

  it('DbService.withTenant() is isolated by RLS for the app role', async () => {
    const dbs = new DbService();
    try {
      const rowsFor = (companyId: string) =>
        dbs.withTenant(companyId, async (tx) => {
          const r = await tx.execute<{ label: string }>(sql`select label from rls_probe.items order by label`);
          return r.rows.map((x) => x.label);
        });
      expect(await rowsFor(A)).toEqual(['a1', 'a2', 'a3']);
      expect(await rowsFor(B)).toEqual(['b1']);
      const outside = await dbs.db.execute(sql`select count(*)::int as n from rls_probe.items`);
      expect(outside.rows[0]).toEqual({ n: 0 });
    } finally {
      await dbs.onModuleDestroy();
    }
  });
});
