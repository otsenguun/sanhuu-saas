#!/usr/bin/env node
/**
 * DB role + эрх + RLS тохиргоо (idempotent — хэдэн ч удаа ажиллуулж болно).
 *
 *   npm run db:setup -w @sanhuu/api          (DATABASE_ADMIN_URL-аар superuser-ээр холбогдоно)
 *   node scripts/db-setup.mjs --check        (зөвхөн шалгана: RLS-гүй tenant хүснэгт байвал exit 1)
 *
 * Хийх зүйлс:
 *  1. `sanhuu_app` (APP_DB_ROLE) login role үүсгэнэ (байхгүй бол; NOSUPERUSER NOBYPASSRLS).
 *  2. Системийн бус бүх schema (platform, ledger, ирээдүйн модулиуд) дээр USAGE, хүснэгтэд CRUD,
 *     sequence-д USAGE/SELECT + ALTER DEFAULT PRIVILEGES.
 *  3. `platform`-оос бусад schema-гийн `company_id` баганатай БҮХ хүснэгтэд
 *     ENABLE + FORCE ROW LEVEL SECURITY, `tenant_isolation` policy-г дахин үүсгэнэ.
 *
 * АНХААР: шинэ хүснэгт/schema нэмсэн (drizzle-kit push / migrate) бүрийн дараа дахин ажиллуулна.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

export const DEFAULT_APP_ROLE = 'sanhuu_app';
/** Апп role-оос UPDATE/DELETE/TRUNCATE эрхийг хасах (зөвхөн нэмэгдэх) хүснэгтүүд */
const APPEND_ONLY_TABLES = ['platform.audit_log', 'payroll.statutory_parameters', 'payroll.insured_types'];
export const DEFAULT_APP_PASSWORD = 'sanhuu_app_dev';
export const TENANT_POLICY = 'tenant_isolation';
/** RLS тавихгүй schema-ууд (platform хүснэгтүүд хэрэглэгчийн олон компанийг харуулна) */
export const RLS_EXCLUDED_SCHEMAS = ['platform', 'billing'];
/** Апп-д эрх өгөхгүй, RLS шалгахгүй schema-ууд (системийн + migration-ий бүртгэл) */
const NON_APP_SCHEMAS = ['pg_catalog', 'information_schema', 'drizzle'];

const TENANT_EXPR = `company_id = nullif(current_setting('app.company_id', true), '')::uuid`;

/** Апп-ийн (системийн бус) schema-ууд */
export async function listAppSchemas(client) {
  const { rows } = await client.query(
    `select nspname from pg_namespace
      where nspname <> all($1::text[])
        and nspname not like 'pg\\_%'
      order by nspname`,
    [NON_APP_SCHEMAS],
  );
  return rows.map((r) => r.nspname);
}

/** `company_id` баганатай, RLS тавих ёстой хүснэгтүүд (platform-оос бусад) */
export async function listTenantTables(client, excludeSchemas = RLS_EXCLUDED_SCHEMAS) {
  const appSchemas = await listAppSchemas(client);
  const schemas = appSchemas.filter((s) => !excludeSchemas.includes(s));
  const { rows } = await client.query(
    `select n.nspname as schema, c.relname as table,
            c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced,
            exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = $2) as has_policy
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attname = 'company_id'
                          and a.attnum > 0 and not a.attisdropped
      where c.relkind in ('r', 'p') and n.nspname = any($1::text[])
      order by 1, 2`,
    [schemas, TENANT_POLICY],
  );
  return rows;
}

/** RLS-гүй / policy-гүй tenant хүснэгтүүд (хоосон бол бүгд хамгаалагдсан) */
export async function findUnprotectedTenantTables(client, excludeSchemas = RLS_EXCLUDED_SCHEMAS) {
  const tables = await listTenantTables(client, excludeSchemas);
  return tables.filter((t) => !t.rls_enabled || !t.rls_forced || !t.has_policy);
}

/**
 * Үндсэн логик. `client` — superuser (эсвэл хангалттай эрхтэй) холболт.
 * Бүгдийг нэг transaction-д хийнэ.
 */
export async function setupDatabase(client, options = {}) {
  const appRole = options.appRole ?? DEFAULT_APP_ROLE;
  const appPassword = options.appPassword ?? DEFAULT_APP_PASSWORD;
  const excludeSchemas = options.rlsExcludedSchemas ?? RLS_EXCLUDED_SCHEMAS;
  const log = options.log ?? (() => {});
  const role = client.escapeIdentifier(appRole);

  await client.query('begin');
  try {
    // 1. Login role
    await client.query(`
      do $$
      begin
        if not exists (select 1 from pg_roles where rolname = ${client.escapeLiteral(appRole)}) then
          create role ${role} login password ${client.escapeLiteral(appPassword)};
        end if;
      exception when duplicate_object then null;
      end $$`);
    await client.query(
      `alter role ${role} with login nosuperuser nobypassrls nocreatedb nocreaterole noreplication`,
    );
    const { rows: dbRows } = await client.query('select current_database() as db');
    await client.query(`grant connect on database ${client.escapeIdentifier(dbRows[0].db)} to ${role}`);

    // 2. Schema / хүснэгт / sequence эрх
    const schemas = await listAppSchemas(client);
    for (const s of schemas) {
      const schema = client.escapeIdentifier(s);
      await client.query(`grant usage on schema ${schema} to ${role}`);
      await client.query(`grant select, insert, update, delete on all tables in schema ${schema} to ${role}`);
      await client.query(`grant usage, select on all sequences in schema ${schema} to ${role}`);
      await client.query(
        `alter default privileges in schema ${schema} grant select, insert, update, delete on tables to ${role}`,
      );
      await client.query(`alter default privileges in schema ${schema} grant usage, select on sequences to ${role}`);
    }
    log(`grants: ${role} -> schemas [${schemas.join(', ')}]`);

    // 2b. Append-only хүснэгтүүд: апп role зөвхөн select/insert хийнэ
    for (const t of APPEND_ONLY_TABLES) {
      const exists = await client.query('select to_regclass($1) as reg', [t]);
      if (!exists.rows[0].reg) continue;
      const [s, n] = t.split('.');
      const qualified = `${client.escapeIdentifier(s)}.${client.escapeIdentifier(n)}`;
      await client.query(`revoke update, delete, truncate on ${qualified} from ${role}`);
    }
    log(`append-only: [${APPEND_ONLY_TABLES.join(', ')}]`);

    // 3. RLS
    const tables = await listTenantTables(client, excludeSchemas);
    for (const t of tables) {
      const qualified = `${client.escapeIdentifier(t.schema)}.${client.escapeIdentifier(t.table)}`;
      await client.query(`alter table ${qualified} enable row level security`);
      await client.query(`alter table ${qualified} force row level security`);
      await client.query(`drop policy if exists ${TENANT_POLICY} on ${qualified}`);
      await client.query(
        `create policy ${TENANT_POLICY} on ${qualified} as permissive for all to public
           using (${TENANT_EXPR}) with check (${TENANT_EXPR})`,
      );
    }
    log(`rls: ${tables.length} table(s) [${tables.map((t) => `${t.schema}.${t.table}`).join(', ')}]`);

    await client.query('commit');
    return { appRole, schemas, rlsTables: tables.map((t) => `${t.schema}.${t.table}`) };
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(import.meta.url);
  const invoked = path.resolve(process.argv[1]);
  return process.platform === 'win32' ? self.toLowerCase() === invoked.toLowerCase() : self === invoked;
}

async function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  // Shell-ээс өгсөн env нь .env-ээс давамгайлна (dotenv override хийхгүй)
  dotenv.config({ path: path.resolve(scriptDir, '../.env'), quiet: true });

  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error('DATABASE_ADMIN_URL тохируулаагүй байна');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    if (process.argv.includes('--check')) {
      const missing = await findUnprotectedTenantTables(client);
      if (missing.length) {
        console.error(`[db-setup] RLS-гүй tenant хүснэгт: ${missing.map((t) => `${t.schema}.${t.table}`).join(', ')}`);
        process.exitCode = 1;
      } else {
        console.log('[db-setup] OK: бүх tenant хүснэгт RLS-тэй');
      }
      return;
    }
    await setupDatabase(client, {
      appRole: process.env.APP_DB_ROLE || DEFAULT_APP_ROLE,
      appPassword: process.env.APP_DB_PASSWORD || DEFAULT_APP_PASSWORD,
      log: (m) => console.log(`[db-setup] ${m}`),
    });
    console.log(`[db-setup] done (${client.database})`);
  } finally {
    await client.end();
  }
}

if (isMainModule()) {
  main().catch((err) => {
    console.error('[db-setup] FAILED:', err.message);
    process.exit(1);
  });
}
