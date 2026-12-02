import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { companies, users } from './platform';

/**
 * Billing schema — эзэмшигч: billing агент. Платформын түвшний (RLS-ээс чөлөөлөгдөнө — db-setup-ийн
 * RLS_EXCLUDED_SCHEMAS-д орсон), хандалтыг апп түвшинд (TenantScoped + billing service) хянана.
 * Мөнгө: numeric(19,2), MNT. Огноо-цаг: timestamptz.
 */
export const billing = pgSchema('billing');

const money = (name: string) => numeric(name, { precision: 19, scale: 2 });
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const billingPeriod = billing.enum('billing_period', ['monthly', 'yearly']);
export const subscriptionStatus = billing.enum('subscription_status', [
  'trialing',
  'active',
  'past_due',
  'grace',
  'read_only',
  'cancelled',
]);
export const billingInvoiceStatus = billing.enum('invoice_status', ['pending', 'paid', 'cancelled', 'expired']);

/** Багц (глобал). Апп эхлэхэд seed хийгдэнэ (байгаа мөрийг дарж бичихгүй — DB-д засвал хадгалагдана). */
export const plans = billing.table(
  'plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    monthlyPrice: money('monthly_price').notNull(),
    yearlyPrice: money('yearly_price').notNull(),
    /** null = хязгааргүй */
    maxUsers: integer('max_users'),
    /** Нэг эзэмшигчийн компанийн тоо; null = хязгааргүй */
    maxCompanies: integer('max_companies'),
    /** Нээгдэх модулиудын код (BillingModuleCode) */
    modules: text('modules').array().notNull().default(sql`'{}'::text[]`),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('plans_code_uq').on(t.code),
    check('plans_prices_chk', sql`monthly_price >= 0 and yearly_price >= 0`),
  ],
);

/** Компани бүрт нэг одоогийн захиалга */
export const subscriptions = billing.table(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    /** Туршилтын үед (хэзээ ч төлөөгүй) null */
    period: billingPeriod('period'),
    status: subscriptionStatus('status').notNull(),
    currentPeriodStart: ts('current_period_start'),
    /** Туршилтын үед = trial_ends_at. Lifecycle үүгээр grace руу шилжүүлнэ. */
    currentPeriodEnd: ts('current_period_end'),
    trialEndsAt: ts('trial_ends_at'),
    graceEndsAt: ts('grace_ends_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('subscriptions_company_uq').on(t.companyId),
    index('subscriptions_status_end_idx').on(t.status, t.currentPeriodEnd),
  ],
);

/** Жил бүрийн нэхэмжлэхийн дугаарын тоолуур (ТН-{он}-{000001}) */
export const billingInvoiceSequences = billing.table('invoice_sequences', {
  year: integer('year').primaryKey(),
  lastNumber: integer('last_number').notNull().default(0),
});

/** Манай SaaS-ийн төлбөрийн нэхэмжлэх (QPay) */
export const billingInvoices = billing.table(
  'billing_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** "ТН-2026-000001" */
    number: text('number').notNull(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    period: billingPeriod('period').notNull(),
    amount: money('amount').notNull(),
    status: billingInvoiceStatus('status').notNull().default('pending'),
    qpayInvoiceId: text('qpay_invoice_id'),
    qrText: text('qr_text'),
    /** base64 PNG */
    qrImage: text('qr_image'),
    paymentUrl: text('payment_url'),
    /** QpayDeeplink[] */
    deeplinks: jsonb('deeplinks').$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    createdByUserId: uuid('created_by_user_id').references(() => users.id),
    expiresAt: ts('expires_at'),
    paidAt: ts('paid_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('billing_invoices_number_uq').on(t.number),
    unique('billing_invoices_qpay_invoice_uq').on(t.qpayInvoiceId),
    index('billing_invoices_company_created_idx').on(t.companyId, t.createdAt),
    index('billing_invoices_status_expires_idx').on(t.status, t.expiresAt),
    check('billing_invoices_amount_chk', sql`amount > 0`),
    check('billing_invoices_paid_chk', sql`(status = 'paid') = (paid_at is not null)`),
  ],
);

/** Баталгаажсан төлбөр (QPay `payment/check`-ийн PAID мөр бүр). Callback body-г хадгалахгүй. */
export const billingPayments = billing.table(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => billingInvoices.id),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** 'qpay' */
    provider: text('provider').notNull(),
    providerPaymentId: text('provider_payment_id').notNull(),
    amount: money('amount').notNull(),
    currency: text('currency').notNull().default('MNT'),
    paidAt: ts('paid_at'),
    /** payment/check-ийн мөр (баталгаажуулсан эх сурвалж) */
    rawPayload: jsonb('raw_payload').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('payments_provider_payment_uq').on(t.provider, t.providerPaymentId),
    index('payments_invoice_idx').on(t.invoiceId),
  ],
);

export const billingReceiptStatus = billing.enum('receipt_status', ['pending', 'issued', 'failed', 'disabled']);

/**
 * Захиалгын төлбөрийн e-barimt (outbox). Нэхэмжлэх paid болох transaction-д нэг мөр үүснэ (invoice_id unique).
 * Илгээх ажил мөрийг атомаар "claim" хийнэ (status='pending' and next_attempt_at <= now → next_attempt_at-ийг lease
 * болгон урагшлуулж, attempts+1) — зэрэг ажилласан хоёр процесс нэг баримтыг давхар илгээхгүй.
 * bill_id_suffix-ийг нэг удаа үүсгэж retry бүрт дахин ашиглана.
 */
export const billingReceipts = billing.table(
  'billing_receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => billingInvoices.id),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    status: billingReceiptStatus('status').notNull(),
    /** 'B2C_RECEIPT' | 'B2B_RECEIPT' — илгээх үед тодорхойлно */
    type: text('type'),
    customerTin: text('customer_tin'),
    billIdSuffix: text('bill_id_suffix').notNull(),
    /** ДДТД */
    receiptId: text('receipt_id'),
    lottery: text('lottery'),
    qrData: text('qr_data'),
    /** PosAPI-ийн буцаасан огноо (string) */
    receiptDate: text('receipt_date'),
    issuedAt: ts('issued_at'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
    /** Хэрэглэгчид харуулж болох Монгол тайлбар */
    lastError: text('last_error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('billing_receipts_invoice_uq').on(t.invoiceId),
    index('billing_receipts_pending_idx').on(t.nextAttemptAt).where(sql`status = 'pending'`),
    check('billing_receipts_issued_chk', sql`(status = 'issued') = (receipt_id is not null)`),
  ],
);
