import { defineConfig } from 'drizzle-kit';

/**
 * Зөвхөн `platform` schema-г push хийх config (platform e2e тестийн DB бэлтгэхэд).
 * Ledger schema-гаас хамааралгүй. DATABASE_ADMIN_URL-ийг command line/env-ээр заавал өгнө.
 *   DATABASE_ADMIN_URL=... npx drizzle-kit push --force --config scripts/drizzle.platform.config.ts
 */
const url = process.env.DATABASE_ADMIN_URL;
if (!url) throw new Error('DATABASE_ADMIN_URL тохируулаагүй байна');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/platform.ts',
  schemaFilter: ['platform'],
  dbCredentials: { url },
  strict: false,
  verbose: false,
});
