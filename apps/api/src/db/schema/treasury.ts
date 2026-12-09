import { sql } from 'drizzle-orm';
import {
  jsonb,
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
import { accounts, journalEntries } from './ledger';
import { partners } from './partners';
import { companies, users } from './platform';

/**
 * Treasury schema (касс, харилцах) — эзэмшигч: ledger+treasury агент (Iteration 2).
 * Дүрэм: хүснэгт бүр `company_id` баганатай, хүснэгт хоорондын холбоос (company_id, id) composite FK.
 * Мөнгө numeric(19,2), огноо date.
 */
export const treasury = pgSchema('treasury');

export const cashBankKind = treasury.enum('cash_bank_kind', ['cash', 'bank']);
export const cashDocType = treasury.enum('cash_doc_type', ['receipt', 'payment']);
export const cashDocStatus = treasury.enum('cash_doc_status', ['draft', 'posted', 'cancelled']);

const money = (name: string) => numeric(name, { precision: 19, scale: 2 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/** Касс / харилцах данс: ЕД-ийн нэг идэвхтэй, бүлэг биш хөрөнгийн дансанд холбогдоно (нэг ЕД данс = нэг касс/харилцах) */
export const cashBankAccounts = treasury.table(
  'cash_bank_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    kind: cashBankKind('kind').notNull(),
    name: text('name').notNull(),
    accountId: uuid('account_id').notNull(),
    bankName: text('bank_name'),
    bankAccountNumber: text('bank_account_number'),
    /** Банкны хуулга импортын баганын профайл (StatementImportProfile) */
    importProfile: jsonb('import_profile'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cash_bank_accounts_company_account_uq').on(t.companyId, t.accountId),
    unique('cash_bank_accounts_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'cash_bank_accounts_account_fk',
      columns: [t.companyId, t.accountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
  ],
);

/** Гүйлгээний загвар (posting rule): мөнгө орох/гарах чиглэл + харьцсан данс */
export const transactionTemplates = treasury.table(
  'transaction_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    direction: cashDocType('direction').notNull(),
    counterAccountId: uuid('counter_account_id').notNull(),
    requiresPartner: boolean('requires_partner').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('transaction_templates_company_code_uq').on(t.companyId, t.code),
    unique('transaction_templates_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'transaction_templates_counter_account_fk',
      columns: [t.companyId, t.counterAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
  ],
);

/** Мөнгөн баримт: кассын орлого/зарлагын ордер, банкны орлого/зарлага */
export const cashDocuments = treasury.table(
  'cash_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** Батлах үед олгоно: "КО-2026-000001". Ноорогт null */
    number: text('number'),
    type: cashDocType('type').notNull(),
    cashBankAccountId: uuid('cash_bank_account_id').notNull(),
    date: date('date').notNull(),
    templateId: uuid('template_id'),
    counterAccountId: uuid('counter_account_id').notNull(),
    partnerId: uuid('partner_id'),
    amount: money('amount').notNull(),
    description: text('description').notNull(),
    personName: text('person_name'),
    /** Iteration 11: валютын касс/харилцахын баримт — amount = round(amount_currency × rate, 2) */
    currency: text('currency'),
    amountCurrency: money('amount_currency'),
    rate: numeric('rate', { precision: 19, scale: 6 }),
    status: cashDocStatus('status').notNull().default('draft'),
    /** Батлахад үүссэн журналын бичилт */
    journalEntryId: uuid('journal_entry_id'),
    /** Цуцлахад үүссэн сторно бичилт */
    reversalEntryId: uuid('reversal_entry_id'),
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
    unique('cash_documents_company_number_uq').on(t.companyId, t.number),
    unique('cash_documents_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'cash_documents_cash_bank_account_fk',
      columns: [t.companyId, t.cashBankAccountId],
      foreignColumns: [cashBankAccounts.companyId, cashBankAccounts.id],
    }),
    foreignKey({
      name: 'cash_documents_template_fk',
      columns: [t.companyId, t.templateId],
      foreignColumns: [transactionTemplates.companyId, transactionTemplates.id],
    }),
    foreignKey({
      name: 'cash_documents_counter_account_fk',
      columns: [t.companyId, t.counterAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'cash_documents_partner_fk',
      columns: [t.companyId, t.partnerId],
      foreignColumns: [partners.companyId, partners.id],
    }),
    foreignKey({
      name: 'cash_documents_journal_entry_fk',
      columns: [t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.companyId, journalEntries.id],
    }),
    foreignKey({
      name: 'cash_documents_reversal_entry_fk',
      columns: [t.companyId, t.reversalEntryId],
      foreignColumns: [journalEntries.companyId, journalEntries.id],
    }),
    index('cash_documents_company_date_idx').on(t.companyId, t.date),
    index('cash_documents_company_account_date_idx').on(t.companyId, t.cashBankAccountId, t.date),
    index('cash_documents_company_entry_idx').on(t.companyId, t.journalEntryId),
    index('cash_documents_company_reversal_idx').on(t.companyId, t.reversalEntryId),
    check('cash_documents_amount_pos_chk', sql`amount > 0`),
    check(
      'cash_documents_currency_chk',
      sql`(currency is null) = (amount_currency is null) and (currency is null) = (rate is null) and (rate is null or (rate > 0 and amount_currency > 0))`,
    ),
    // Ноорог: дугааргүй, бичилтгүй. Батлагдсан/цуцлагдсан: дугаартай, бичилттэй. Цуцлагдсан ⇔ сторно бичилттэй.
    check('cash_documents_number_status_chk', sql`(status = 'draft') = (number is null)`),
    check('cash_documents_entry_status_chk', sql`(status = 'draft') = (journal_entry_id is null)`),
    check('cash_documents_reversal_status_chk', sql`(status = 'cancelled') = (reversal_entry_id is not null)`),
  ],
);

/** Мөнгөн баримтын дугаарын тоолуур (компани × цуврал (КО/КЗ/БО/БЗ) × он), SELECT ... FOR UPDATE — завсаргүй */
export const cashDocumentSequences = treasury.table(
  'cash_document_sequences',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    series: text('series').notNull(),
    year: integer('year').notNull(),
    lastNumber: integer('last_number').notNull().default(0),
  },
  (t) => [primaryKey({ name: 'cash_document_sequences_pk', columns: [t.companyId, t.series, t.year] })],
);

export const statementLineStatus = treasury.enum('statement_line_status', ['new', 'posted', 'ignored']);
export const bankRuleDirection = treasury.enum('bank_rule_direction', ['in', 'out', 'any']);

/** Банкны хуулгын импорт (файл бүр) */
export const bankStatementImports = treasury.table(
  'bank_statement_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    cashBankAccountId: uuid('cash_bank_account_id').notNull(),
    fileName: text('file_name').notNull().default(''),
    lineCount: integer('line_count').notNull().default(0),
    duplicateCount: integer('duplicate_count').notNull().default(0),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('bank_statement_imports_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'bank_statement_imports_account_fk',
      columns: [t.companyId, t.cashBankAccountId],
      foreignColumns: [cashBankAccounts.companyId, cashBankAccounts.id],
    }),
  ],
);

/** Хуулгын мөр. hash = sha256(данс|огноо|дүн|утга|лавлагаа) — данс бүрт давтагдашгүй (давхар импортлохгүй). */
export const bankStatementLines = treasury.table(
  'bank_statement_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    importId: uuid('import_id').notNull(),
    cashBankAccountId: uuid('cash_bank_account_id').notNull(),
    date: date('date').notNull(),
    /** + орлого / − зарлага */
    amount: money('amount').notNull(),
    description: text('description').notNull().default(''),
    reference: text('reference'),
    counterpartyName: text('counterparty_name'),
    counterpartyAccount: text('counterparty_account'),
    hash: text('hash').notNull(),
    status: statementLineStatus('status').notNull().default('new'),
    cashDocumentId: uuid('cash_document_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('bank_statement_lines_company_id_uq').on(t.companyId, t.id),
    unique('bank_statement_lines_account_hash_uq').on(t.companyId, t.cashBankAccountId, t.hash),
    index('bank_statement_lines_account_status_idx').on(t.companyId, t.cashBankAccountId, t.status, t.date),
    foreignKey({
      name: 'bank_statement_lines_import_fk',
      columns: [t.companyId, t.importId],
      foreignColumns: [bankStatementImports.companyId, bankStatementImports.id],
    }),
    foreignKey({
      name: 'bank_statement_lines_account_fk',
      columns: [t.companyId, t.cashBankAccountId],
      foreignColumns: [cashBankAccounts.companyId, cashBankAccounts.id],
    }),
    foreignKey({
      name: 'bank_statement_lines_cash_doc_fk',
      columns: [t.companyId, t.cashDocumentId],
      foreignColumns: [cashDocuments.companyId, cashDocuments.id],
    }),
    check('bank_statement_lines_amount_chk', sql`amount <> 0`),
  ],
);

/** Түлхүүр үгийн дүрэм: гүйлгээний утга/харьцсан нэрэнд keyword байвал загвар/данс (+ харилцагч) санал болгоно */
export const bankRules = treasury.table(
  'bank_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    keyword: text('keyword').notNull(),
    direction: bankRuleDirection('direction').notNull().default('any'),
    templateId: uuid('template_id'),
    counterAccountId: uuid('counter_account_id'),
    partnerId: uuid('partner_id'),
    priority: integer('priority').notNull().default(100),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('bank_rules_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'bank_rules_template_fk',
      columns: [t.companyId, t.templateId],
      foreignColumns: [transactionTemplates.companyId, transactionTemplates.id],
    }),
    foreignKey({
      name: 'bank_rules_account_fk',
      columns: [t.companyId, t.counterAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'bank_rules_partner_fk',
      columns: [t.companyId, t.partnerId],
      foreignColumns: [partners.companyId, partners.id],
    }),
    check('bank_rules_target_chk', sql`template_id is not null or counter_account_id is not null`),
  ],
);
