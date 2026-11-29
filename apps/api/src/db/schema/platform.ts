import { boolean, index, integer, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Platform schema — RLS-гүй (хэрэглэгч олон компанийн жагсаалтаа харах ёстой).
 * Эзэмшигч: platform агент. Багана НЭМЖ болно, нэр өөрчлөх/устгахгүй (ledger үүнийг reference хийнэ).
 */
export const platform = pgSchema('platform');

export const companyRole = platform.enum('company_role', [
  'owner',
  'chief_accountant',
  'accountant',
  'cashier',
  'viewer',
]);

export const users = platform.table('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const companies = platform.table('companies', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  registrationNumber: text('registration_number').notNull(),
  isVatPayer: boolean('is_vat_payer').notNull().default(false),
  fiscalYearStartMonth: integer('fiscal_year_start_month').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const companyUsers = platform.table(
  'company_users',
  {
    companyId: uuid('company_id').notNull().references(() => companies.id),
    userId: uuid('user_id').notNull().references(() => users.id),
    role: companyRole('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.userId] }), index().on(t.userId)],
);

/** Refresh token: зөвхөн sha256 hash хадгална. Refresh бүрт rotate (хуучныг revoke) хийнэ. */
export const refreshTokens = platform.table(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);
