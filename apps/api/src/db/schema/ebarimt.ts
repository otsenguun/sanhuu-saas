import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, numeric, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { invoices } from './invoicing';
import { companies, users } from './platform';

/** Ebarimt schema — эзэмшигч: ebarimt агент. Tenant хүснэгт бүр company_id + (company_id, id) composite FK. */
export const ebarimt = pgSchema('ebarimt');

export const receiptStatus = ebarimt.enum('receipt_status', ['pending', 'issued', 'failed', 'returned']);
export const receiptType = ebarimt.enum('receipt_type', ['B2C_RECEIPT', 'B2B_RECEIPT']);
export const receiptSourceType = ebarimt.enum('receipt_source_type', ['sales_invoice']);

const money = (name: string) => numeric(name, { precision: 19, scale: 2 });

/** Компанийн e-barimt (PosAPI) тохиргоо — нэг мөр */
export const ebarimtSettings = ebarimt.table(
  'ebarimt_settings',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    enabled: boolean('enabled').notNull().default(false),
    merchantTin: text('merchant_tin').notNull().default(''),
    districtCode: text('district_code').notNull().default(''),
    branchNo: text('branch_no').notNull().default('001'),
    posNo: text('pos_no').notNull().default('001'),
    posApiBaseUrl: text('pos_api_base_url').notNull().default('http://localhost:7080'),
    autoIssue: boolean('auto_issue').notNull().default(false),
    defaultClassificationCode: text('default_classification_code').notNull().default('0000000'),
    defaultMeasureUnit: text('default_measure_unit').notNull().default('ш'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'ebarimt_settings_pk', columns: [t.companyId] })],
);

/** e-barimt баримт. Нэг эх баримтад зөвхөн нэг идэвхтэй (буцаагдаагүй) мөр (partial unique). */
export const receipts = ebarimt.table(
  'receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    sourceType: receiptSourceType('source_type').notNull(),
    sourceId: uuid('source_id').notNull(),
    type: receiptType('type').notNull(),
    customerTin: text('customer_tin'),
    consumerNo: text('consumer_no'),
    totalAmount: money('total_amount').notNull(),
    vatAmount: money('vat_amount').notNull(),
    cityTaxAmount: money('city_tax_amount').notNull().default('0'),
    payload: jsonb('payload').notNull(),
    status: receiptStatus('status').notNull().default('pending'),
    ddtd: text('ddtd'),
    lottery: text('lottery'),
    qrData: text('qr_data'),
    /** PosAPI хариуны огноо — буцаахад шаардлагатай */
    posDate: text('pos_date'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    returnedAt: timestamp('returned_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: 'receipts_invoice_fk', columns: [t.companyId, t.sourceId], foreignColumns: [invoices.companyId, invoices.id] }),
    uniqueIndex('receipts_active_source_uq').on(t.companyId, t.sourceType, t.sourceId).where(sql`status <> 'returned'`),
    index('receipts_company_status_idx').on(t.companyId, t.status, t.createdAt),
    index('receipts_company_ddtd_idx').on(t.companyId, t.ddtd),
    check('receipts_issued_chk', sql`status <> 'issued' or ddtd is not null`),
  ],
);
