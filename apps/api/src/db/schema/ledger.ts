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
import { partners } from './partners';
import { companies, users } from './platform';

/**
 * Ledger schema — эзэмшигч: ledger агент.
 * Дүрэм: хүснэгт бүр `company_id uuid not null references platform.companies(id)` баганатай
 * (RLS энэ баганаар автоматаар идэвхжинэ). Мөнгө: numeric(19,2). Огноо: date.
 *
 * Tenant бүрэн бүтэн байдал: хүснэгт хоорондын холбоос бүр (company_id, *_id) composite FK-аар
 * явна — өөр компанийн данс/бичилт/үе рүү DB түвшинд ч холбогдож чадахгүй.
 */
export const ledger = pgSchema('ledger');

export const accountType = ledger.enum('account_type', ['asset', 'liability', 'equity', 'revenue', 'expense']);
export const normalBalance = ledger.enum('normal_balance', ['debit', 'credit']);
/** Харилцагчаар нээлттэй тооцоо хөтлөх данс (arap) */
export const partnerLedger = ledger.enum('partner_ledger', ['receivable', 'payable']);
export const periodStatus = ledger.enum('period_status', ['open', 'closed']);
export const entryStatus = ledger.enum('entry_status', ['draft', 'posted', 'reversed']);
/**
 * Бичилтийн эх үүсвэр: manual — журналаар гараар; treasury — мөнгөн баримт/шилжүүлгээс автоматаар;
 * opening — эхний үлдэгдэл (statements модуль; компанид идэвхтэй нь нэг л ширхэг);
 * invoicing — борлуулалт/худалдан авалтын нэхэмжлэхээс (invoicing модуль)
 */
export const entrySource = ledger.enum('entry_source', [
  'manual',
  'treasury',
  'opening',
  'invoicing',
  'inventory',
  'fixed_assets',
  'payroll',
  /** Iteration 11: ханшийн тэгшитгэл, жилийн хаалт */
  'fx_revaluation',
  'closing',
]);

const money = (name: string) => numeric(name, { precision: 19, scale: 2 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/** Дансны төлөвлөгөө (мод бүтэцтэй) */
export const accounts = ledger.table(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    type: accountType('type').notNull(),
    normalBalance: normalBalance('normal_balance').notNull(),
    parentId: uuid('parent_id'),
    /** Бүлэг данс: гүйлгээ бичигдэхгүй, зөвхөн нэгтгэнэ */
    isGroup: boolean('is_group').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    /**
     * Санхүүгийн тайлангийн (СБТ/ОДТ) мөрийн код — statements модулийн тодорхойлолтоос (жишээ нь 'BS_CASH').
     * null бол стандарт дансны төлөвлөгөө / эцэг данснаас өвлөнө.
     */
    statementLine: text('statement_line'),
    partnerLedger: partnerLedger('partner_ledger'),
    /** Iteration 11: валютын данс (ISO код, null = төгрөг). Гүйлгээтэй бол өөрчлөхгүй */
    currency: text('currency'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('accounts_company_code_uq').on(t.companyId, t.code),
    unique('accounts_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'accounts_parent_fk',
      columns: [t.companyId, t.parentId],
      foreignColumns: [t.companyId, t.id],
    }),
    index('accounts_company_parent_idx').on(t.companyId, t.parentId),
    check('accounts_parent_not_self_chk', sql`parent_id is null or parent_id <> id`),
    check('accounts_currency_chk', sql`currency is null or (currency ~ '^[A-Z]{3}$' and currency <> 'MNT')`),
  ],
);

/** Тайлант үе (сар) */
export const fiscalPeriods = ledger.table(
  'fiscal_periods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: periodStatus('status').notNull().default('open'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('fiscal_periods_company_year_month_uq').on(t.companyId, t.year, t.month),
    unique('fiscal_periods_company_id_uq').on(t.companyId, t.id),
    index('fiscal_periods_company_dates_idx').on(t.companyId, t.startDate, t.endDate),
    check('fiscal_periods_month_chk', sql`month between 1 and 12`),
    check('fiscal_periods_dates_chk', sql`start_date <= end_date`),
  ],
);

/** Журналын бичилтийн толгой */
export const journalEntries = ledger.table(
  'journal_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** Батлах үед олгоно: "ЖБ-2026-000001". Ноорогт null */
    number: text('number'),
    date: date('date').notNull(),
    description: text('description').notNull(),
    reference: text('reference'),
    status: entryStatus('status').notNull().default('draft'),
    /** manual-аас бусад бичилтийг журналаар засах/устгах/батлах/сторнодохгүй — эх модулиараа */
    source: entrySource('source').notNull().default('manual'),
    periodId: uuid('period_id'),
    reversalOfId: uuid('reversal_of_id'),
    reversedById: uuid('reversed_by_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    postedBy: uuid('posted_by').references(() => users.id),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('journal_entries_company_number_uq').on(t.companyId, t.number),
    unique('journal_entries_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'journal_entries_period_fk',
      columns: [t.companyId, t.periodId],
      foreignColumns: [fiscalPeriods.companyId, fiscalPeriods.id],
    }),
    foreignKey({
      name: 'journal_entries_reversal_of_fk',
      columns: [t.companyId, t.reversalOfId],
      foreignColumns: [t.companyId, t.id],
    }),
    foreignKey({
      name: 'journal_entries_reversed_by_fk',
      columns: [t.companyId, t.reversedById],
      foreignColumns: [t.companyId, t.id],
    }),
    index('journal_entries_company_date_idx').on(t.companyId, t.date),
    index('journal_entries_company_status_date_idx').on(t.companyId, t.status, t.date),
    // Ноорог дугааргүй; батлагдсан/буцаагдсан бичилт заавал дугаартай, батласан огноотой, үетэй.
    check('journal_entries_number_status_chk', sql`(status = 'draft') = (number is null)`),
    check(
      'journal_entries_posted_fields_chk',
      sql`status = 'draft' or (posted_at is not null and posted_by is not null and period_id is not null)`,
    ),
    check('journal_entries_reversed_chk', sql`(status = 'reversed') = (reversed_by_id is not null)`),
  ],
);

/** Журналын мөр: мөр бүр зөвхөн дебит эсвэл кредит дүнтэй */
export const journalLines = ledger.table(
  'journal_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    entryId: uuid('entry_id').notNull(),
    lineNo: integer('line_no').notNull(),
    accountId: uuid('account_id').notNull(),
    debit: money('debit').notNull().default('0'),
    credit: money('credit').notNull().default('0'),
    description: text('description'),
    /** Авлага/өглөгийн мөрөнд харилцагч (Iteration 2) */
    partnerId: uuid('partner_id'),
    /**
     * Iteration 11: валютын дансны мөр — валютын код ба дүн (debit/credit-тэй ижил талд, сөрөг биш).
     * Ханшийн тэгшитгэлийн мөрөнд amount_currency = 0 (зөвхөн төгрөгийн зөрүү).
     */
    currency: text('currency'),
    amountCurrency: money('amount_currency'),
  },
  (t) => [
    unique('journal_lines_entry_line_uq').on(t.entryId, t.lineNo),
    unique('journal_lines_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'journal_lines_entry_fk',
      columns: [t.companyId, t.entryId],
      foreignColumns: [journalEntries.companyId, journalEntries.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'journal_lines_account_fk',
      columns: [t.companyId, t.accountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'journal_lines_partner_fk',
      columns: [t.companyId, t.partnerId],
      foreignColumns: [partners.companyId, partners.id],
    }),
    index('journal_lines_company_account_idx').on(t.companyId, t.accountId),
    index('journal_lines_company_partner_idx').on(t.companyId, t.partnerId),
    check('journal_lines_debit_nonneg_chk', sql`debit >= 0`),
    check('journal_lines_credit_nonneg_chk', sql`credit >= 0`),
    check('journal_lines_one_side_chk', sql`(debit = 0) <> (credit = 0)`),
    check('journal_lines_currency_chk', sql`(currency is null) = (amount_currency is null) and (amount_currency is null or amount_currency >= 0)`),
  ],
);

/** Iteration 11: Ханш (1 валют = rate ₮), компани × валют × өдөр нэг утга */
export const exchangeRates = ledger.table(
  'exchange_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    currency: text('currency').notNull(),
    date: date('date').notNull(),
    rate: numeric('rate', { precision: 19, scale: 6 }).notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('exchange_rates_company_currency_date_uq').on(t.companyId, t.currency, t.date),
    check('exchange_rates_rate_chk', sql`rate > 0`),
    check('exchange_rates_currency_chk', sql`currency ~ '^[A-Z]{3}$' and currency <> 'MNT'`),
  ],
);

/** Бичилтийн дугаарын тоолуур (компани × он), `SELECT ... FOR UPDATE`-ээр түгжинэ — завсаргүй дугаарлалт */
export const journalNumberSequences = ledger.table(
  'journal_number_sequences',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    year: integer('year').notNull(),
    lastNumber: integer('last_number').notNull().default(0),
  },
  (t) => [primaryKey({ name: 'journal_number_sequences_pk', columns: [t.companyId, t.year] })],
);

/** Iteration 19: Давтагдах журналын бичилтийн загвар */
export const recurringEntries = ledger.table(
  'recurring_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    name: text('name').notNull(),
    description: text('description').notNull(),
    reference: text('reference'),
    /** monthly | quarterly | yearly */
    frequency: text('frequency').notNull(),
    dayOfMonth: integer('day_of_month').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    autoPost: boolean('auto_post').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    /** Үүсээгүй дараагийн давталт (байхгүй бол null) */
    nextDate: date('next_date'),
    lastGeneratedDate: date('last_generated_date'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('recurring_entries_company_id_uq').on(t.companyId, t.id),
    index('recurring_entries_company_active_idx').on(t.companyId, t.isActive),
    check('recurring_entries_day_chk', sql`day_of_month between 1 and 31`),
    check('recurring_entries_frequency_chk', sql`frequency in ('monthly', 'quarterly', 'yearly')`),
    check('recurring_entries_dates_chk', sql`end_date is null or end_date >= start_date`),
  ],
);

export const recurringEntryLines = ledger.table(
  'recurring_entry_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    recurringEntryId: uuid('recurring_entry_id').notNull(),
    lineNo: integer('line_no').notNull(),
    accountId: uuid('account_id').notNull(),
    debit: money('debit').notNull().default('0'),
    credit: money('credit').notNull().default('0'),
    description: text('description'),
    partnerId: uuid('partner_id'),
  },
  (t) => [
    unique('recurring_entry_lines_entry_line_uq').on(t.recurringEntryId, t.lineNo),
    foreignKey({
      name: 'recurring_entry_lines_entry_fk',
      columns: [t.companyId, t.recurringEntryId],
      foreignColumns: [recurringEntries.companyId, recurringEntries.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'recurring_entry_lines_account_fk',
      columns: [t.companyId, t.accountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'recurring_entry_lines_partner_fk',
      columns: [t.companyId, t.partnerId],
      foreignColumns: [partners.companyId, partners.id],
    }),
    index('recurring_entry_lines_company_account_idx').on(t.companyId, t.accountId),
    check('recurring_entry_lines_debit_nonneg_chk', sql`debit >= 0`),
    check('recurring_entry_lines_credit_nonneg_chk', sql`credit >= 0`),
    check('recurring_entry_lines_one_side_chk', sql`(debit = 0) <> (credit = 0)`),
  ],
);

/** Үүссэн давталтууд. Ноорог устсан ч мөр үлдэнэ (journal_entry_id → null) — дахин үүсгэхгүй. */
export const recurringEntryRuns = ledger.table(
  'recurring_entry_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    recurringEntryId: uuid('recurring_entry_id').notNull(),
    occurrenceDate: date('occurrence_date').notNull(),
    journalEntryId: uuid('journal_entry_id'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('recurring_entry_runs_occurrence_uq').on(t.companyId, t.recurringEntryId, t.occurrenceDate),
    foreignKey({
      name: 'recurring_entry_runs_entry_fk',
      columns: [t.companyId, t.recurringEntryId],
      foreignColumns: [recurringEntries.companyId, recurringEntries.id],
    }),
    // Composite FK-д SET NULL нь NOT NULL company_id-г бас null болгох тул journal_entry_id дангаараа FK
    // (journal_entries.id нь PK; tenant бүрэн бүтэн байдлыг сервис + RLS хангана).
    foreignKey({
      name: 'recurring_entry_runs_journal_fk',
      columns: [t.journalEntryId],
      foreignColumns: [journalEntries.id],
    }).onDelete('set null'),
    index('recurring_entry_runs_journal_idx').on(t.companyId, t.journalEntryId),
  ],
);
