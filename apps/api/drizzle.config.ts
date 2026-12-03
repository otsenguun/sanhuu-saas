import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

// Schema өөрчлөхдөө (DDL) admin эрхтэй холболт ашиглана. Апп өөрөө DATABASE_URL-аар (sanhuu_app role) холбогдоно.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  schemaFilter: ['platform', 'ledger', 'partners', 'treasury', 'billing', 'invoicing', 'ebarimt', 'inventory', 'fixed_assets', 'payroll', 'arap'],
  dbCredentials: { url: process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL! },
  strict: true,
});
