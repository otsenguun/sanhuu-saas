import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { items, warehouses } from './inventory';
import { accounts, journalEntries } from './ledger';
import { partners } from './partners';
import { companies, users } from './platform';
import { cashDocuments } from './treasury';

/**
 * Invoicing schema — эзэмшигч: invoicing агент. Борлуулалт/худалдан авалтын нэхэмжлэх, төлбөрийн тулгалт, НӨАТ.
 * Дүрэм: tenant хүснэгт бүр company_id + (company_id, id) composite FK; мөнгө numeric(19,2), тоо numeric(19,4).
 * `tax_rates` — глобал (company_id-гүй, RLS-гүй), хүчин төгөлдөр болох огноотой (PLAN §2.3 #6).
 */
export const invoicing = pgSchema('invoicing');

export const invoiceKind = invoicing.enum('invoice_kind', ['sales', 'purchase']);
export const invoiceStatus = invoicing.enum('invoice_status', ['draft', 'posted', 'cancelled']);
export const vatTreatment = invoicing.enum('vat_treatment', ['standard', 'zero', 'exempt', 'none']);

const money = (name: string) => numeric(name, { precision: 19, scale: 2 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/** Татварын хувь (глобал): код × хүчин төгөлдөр болох огноо. Баримтын огноонд хамгийн сүүлд хүчин төгөлдөр болсныг авна. */
export const taxRates = invoicing.table(
  'tax_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    /** Хувь: 10.00 = 10% */
    rate: numeric('rate', { precision: 7, scale: 4 }).notNull(),
    effectiveFrom: date('effective_from').notNull(),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('tax_rates_code_from_uq').on(t.code, t.effectiveFrom),
    check('tax_rates_rate_chk', sql`rate >= 0 and rate < 100`),
  ],
);

/** Компанийн нэхэмжлэхийн тохиргоо (нэг мөр) */
export const invoicingSettings = invoicing.table(
  'invoicing_settings',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    arAccountId: uuid('ar_account_id'),
    apAccountId: uuid('ap_account_id'),
    outputVatAccountId: uuid('output_vat_account_id'),
    inputVatAccountId: uuid('input_vat_account_id'),
    defaultRevenueAccountId: uuid('default_revenue_account_id'),
    defaultExpenseAccountId: uuid('default_expense_account_id'),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'invoicing_settings_pk', columns: [t.companyId] }),
    foreignKey({ name: 'invoicing_settings_ar_fk', columns: [t.companyId, t.arAccountId], foreignColumns: [accounts.companyId, accounts.id] }),
    foreignKey({ name: 'invoicing_settings_ap_fk', columns: [t.companyId, t.apAccountId], foreignColumns: [accounts.companyId, accounts.id] }),
    foreignKey({
      name: 'invoicing_settings_output_vat_fk',
      columns: [t.companyId, t.outputVatAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'invoicing_settings_input_vat_fk',
      columns: [t.companyId, t.inputVatAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'invoicing_settings_revenue_fk',
      columns: [t.companyId, t.defaultRevenueAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'invoicing_settings_expense_fk',
      columns: [t.companyId, t.defaultExpenseAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
  ],
);

/** Нэхэмжлэхийн толгой (борлуулалт/худалдан авалт) */
export const invoices = invoicing.table(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    kind: invoiceKind('kind').notNull(),
    /** Батлах үед: "БН-2026-000001" / "ХН-2026-000001". Ноорогт null */
    number: text('number'),
    status: invoiceStatus('status').notNull().default('draft'),
    partnerId: uuid('partner_id').notNull(),
    date: date('date').notNull(),
    dueDate: date('due_date').notNull(),
    reference: text('reference'),
    supplierInvoiceNumber: text('supplier_invoice_number'),
    description: text('description'),
    netAmount: money('net_amount').notNull(),
    vatAmount: money('vat_amount').notNull(),
    totalAmount: money('total_amount').notNull(),
    /** purchase: НӨАТ-ын авлагад бичигдсэн эсэх (компани НӨАТ төлөгч); sales: true */
    vatDeductible: boolean('vat_deductible').notNull().default(true),
    /** Батлахад хэрэглэсэн авлага/өглөгийн данс */
    partyAccountId: uuid('party_account_id'),
    journalEntryId: uuid('journal_entry_id'),
    reversalEntryId: uuid('reversal_entry_id'),
    /** Бараатай (itemId) мөр байвал заавал — бараа материалын хөдөлгөөний агуулах */
    warehouseId: uuid('warehouse_id'),
    cancelDate: date('cancel_date'),
    cancelReason: text('cancel_reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    postedBy: uuid('posted_by').references(() => users.id),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('invoices_company_number_uq').on(t.companyId, t.number),
    unique('invoices_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'invoices_warehouse_fk',
      columns: [t.companyId, t.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
    }),
    foreignKey({ name: 'invoices_partner_fk', columns: [t.companyId, t.partnerId], foreignColumns: [partners.companyId, partners.id] }),
    foreignKey({
      name: 'invoices_party_account_fk',
      columns: [t.companyId, t.partyAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'invoices_journal_entry_fk',
      columns: [t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.companyId, journalEntries.id],
    }),
    foreignKey({
      name: 'invoices_reversal_entry_fk',
      columns: [t.companyId, t.reversalEntryId],
      foreignColumns: [journalEntries.companyId, journalEntries.id],
    }),
    index('invoices_company_kind_date_idx').on(t.companyId, t.kind, t.date),
    index('invoices_company_partner_idx').on(t.companyId, t.partnerId),
    index('invoices_company_entry_idx').on(t.companyId, t.journalEntryId),
    index('invoices_company_reversal_idx').on(t.companyId, t.reversalEntryId),
    check('invoices_amounts_chk', sql`net_amount >= 0 and vat_amount >= 0 and total_amount = net_amount + vat_amount`),
    check('invoices_due_date_chk', sql`due_date >= date`),
    check('invoices_number_status_chk', sql`(status = 'draft') = (number is null)`),
    check(
      'invoices_posted_fields_chk',
      sql`(status = 'draft') = (journal_entry_id is null) and (status = 'draft') = (party_account_id is null)`,
    ),
    check('invoices_cancel_chk', sql`(status = 'cancelled') = (reversal_entry_id is not null and cancel_date is not null)`),
    check('invoices_supplier_no_chk', sql`kind = 'purchase' or supplier_invoice_number is null`),
  ],
);

/** Нэхэмжлэхийн мөр: цэвэр/НӨАТ/нийт дүнг сервер тооцно (мөр бүрт ROUND_HALF_UP 2 орон) */
export const invoiceLines = invoicing.table(
  'invoice_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    invoiceId: uuid('invoice_id').notNull(),
    lineNo: integer('line_no').notNull(),
    description: text('description').notNull(),
    accountId: uuid('account_id').notNull(),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
    unitPrice: money('unit_price').notNull(),
    vatTreatment: vatTreatment('vat_treatment').notNull(),
    vatRate: numeric('vat_rate', { precision: 7, scale: 4 }).notNull(),
    netAmount: money('net_amount').notNull(),
    vatAmount: money('vat_amount').notNull(),
    totalAmount: money('total_amount').notNull(),
    /** Бараа материал (заавал биш) */
    itemId: uuid('item_id'),
  },
  (t) => [
    unique('invoice_lines_invoice_line_uq').on(t.invoiceId, t.lineNo),
    foreignKey({
      name: 'invoice_lines_invoice_fk',
      columns: [t.companyId, t.invoiceId],
      foreignColumns: [invoices.companyId, invoices.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'invoice_lines_account_fk',
      columns: [t.companyId, t.accountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'invoice_lines_item_fk',
      columns: [t.companyId, t.itemId],
      foreignColumns: [items.companyId, items.id],
    }),
    index('invoice_lines_company_invoice_idx').on(t.companyId, t.invoiceId),
    check('invoice_lines_amounts_chk', sql`quantity > 0 and unit_price > 0 and net_amount > 0 and vat_amount >= 0`),
    check('invoice_lines_total_chk', sql`total_amount = net_amount + vat_amount`),
  ],
);

/** Төлбөрийн тулгалт: батлагдсан мөнгөн баримт (treasury) → батлагдсан нэхэмжлэх. Цуцлагдсан баримтынх тооцогдохгүй. */
export const paymentAllocations = invoicing.table(
  'payment_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    cashDocumentId: uuid('cash_document_id').notNull(),
    invoiceId: uuid('invoice_id').notNull(),
    amount: money('amount').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('payment_allocations_doc_invoice_uq').on(t.companyId, t.cashDocumentId, t.invoiceId),
    foreignKey({
      name: 'payment_allocations_cash_document_fk',
      columns: [t.companyId, t.cashDocumentId],
      foreignColumns: [cashDocuments.companyId, cashDocuments.id],
    }),
    foreignKey({
      name: 'payment_allocations_invoice_fk',
      columns: [t.companyId, t.invoiceId],
      foreignColumns: [invoices.companyId, invoices.id],
    }),
    index('payment_allocations_company_invoice_idx').on(t.companyId, t.invoiceId),
    index('payment_allocations_company_doc_idx').on(t.companyId, t.cashDocumentId),
    check('payment_allocations_amount_pos_chk', sql`amount > 0`),
  ],
);

/** Нэхэмжлэхийн дугаарын тоолуур (компани × цуврал (БН/ХН) × он), SELECT ... FOR UPDATE — завсаргүй */
export const invoiceNumberSequences = invoicing.table(
  'invoice_number_sequences',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    series: text('series').notNull(),
    year: integer('year').notNull(),
    lastNumber: integer('last_number').notNull().default(0),
  },
  (t) => [primaryKey({ name: 'invoice_number_sequences_pk', columns: [t.companyId, t.series, t.year] })],
);
