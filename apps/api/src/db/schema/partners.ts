import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgSchema, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { companies } from './platform';

/**
 * Partners schema — эзэмшигч: partners агент (Iteration 2). Багана НЭМЖ болно, байгаа баганын нэр/төрлийг
 * өөрчлөхгүй (ledger.journal_lines болон treasury нь (company_id, id)-аар reference хийнэ).
 * RLS: company_id баганатай тул db-setup автоматаар хамгаална.
 */
export const partnersSchema = pgSchema('partners');

export const partnerType = partnersSchema.enum('partner_type', ['organization', 'individual']);

export const partners = partnersSchema.table(
  'partners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** "Х-00001" — компани тус бүрт завсаргүй */
    code: text('code').notNull(),
    type: partnerType('type').notNull(),
    name: text('name').notNull(),
    registrationNumber: text('registration_number'),
    isVatPayer: boolean('is_vat_payer').notNull().default(false),
    isCustomer: boolean('is_customer').notNull().default(true),
    isSupplier: boolean('is_supplier').notNull().default(false),
    /** Банкны дансны дугаарууд (хуулга импортод таних) */
    bankAccounts: text('bank_accounts').array().notNull().default(sql`'{}'::text[]`),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    note: text('note'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('partners_company_id_uq').on(t.companyId, t.id),
    unique('partners_company_code_uq').on(t.companyId, t.code),
    unique('partners_company_regno_uq').on(t.companyId, t.registrationNumber),
    index('partners_company_name_idx').on(t.companyId, sql`lower(${t.name})`),
  ],
);

/** Харилцагчийн кодын тоолуур (компани бүрт нэг мөр), SELECT ... FOR UPDATE */
export const partnerCodeSequences = partnersSchema.table(
  'partner_code_sequences',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    lastNumber: integer('last_number').notNull().default(0),
  },
  (t) => [primaryKey({ name: 'partner_code_sequences_pk', columns: [t.companyId] })],
);
