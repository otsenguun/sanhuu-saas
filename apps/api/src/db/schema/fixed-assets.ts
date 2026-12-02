import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts, journalEntries } from './ledger';
import { partners } from './partners';
import { companies, users } from './platform';

/**
 * Fixed assets schema (үндсэн хөрөнгө) — эзэмшигч: fixed-assets агентууд (Iteration 8).
 * Дүрэм: хүснэгт бүр `company_id` (RLS), (company_id, id) composite FK. Мөнгө numeric(19,2), огноо date.
 * Хуримтлагдсан элэгдэл = opening_accumulated + posted run-уудын depreciation_lines.amount нийлбэр.
 */
export const fixedAssets = pgSchema('fixed_assets');

export const depreciationMethod = fixedAssets.enum('depreciation_method', ['straight_line', 'declining_balance']);
export const assetStatus = fixedAssets.enum('asset_status', ['draft', 'active', 'disposed']);
export const disposalType = fixedAssets.enum('disposal_type', ['sale', 'write_off']);
export const runStatus = fixedAssets.enum('run_status', ['posted', 'cancelled']);

const money = (name: string) => numeric(name, { precision: 19, scale: 2 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const companyId = () =>
  uuid('company_id')
    .notNull()
    .references(() => companies.id);
/** (company_id, account_id) → ledger.accounts */
const accountFk = (name: string, company: AnyPgColumn, account: AnyPgColumn) =>
  foreignKey({ name, columns: [company, account], foreignColumns: [accounts.companyId, accounts.id] });
const entryFk = (name: string, company: AnyPgColumn, entry: AnyPgColumn) =>
  foreignKey({ name, columns: [company, entry], foreignColumns: [journalEntries.companyId, journalEntries.id] });

export const faSettings = fixedAssets.table(
  'settings',
  {
    companyId: uuid('company_id')
      .primaryKey()
      .references(() => companies.id),
    gainAccountId: uuid('gain_account_id'),
    lossAccountId: uuid('loss_account_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [accountFk('fa_settings_gain_fk', t.companyId, t.gainAccountId), accountFk('fa_settings_loss_fk', t.companyId, t.lossAccountId)],
);

export const assetCategories = fixedAssets.table(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    isIntangible: boolean('is_intangible').notNull().default(false),
    assetAccountId: uuid('asset_account_id').notNull(),
    accumulatedAccountId: uuid('accumulated_account_id').notNull(),
    expenseAccountId: uuid('expense_account_id').notNull(),
    defaultMethod: depreciationMethod('default_method').notNull().default('straight_line'),
    defaultUsefulLifeMonths: integer('default_useful_life_months').notNull(),
    taxUsefulLifeMonths: integer('tax_useful_life_months').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('fa_categories_company_code_uq').on(t.companyId, t.code),
    unique('fa_categories_company_id_uq').on(t.companyId, t.id),
    accountFk('fa_categories_asset_account_fk', t.companyId, t.assetAccountId),
    accountFk('fa_categories_accumulated_account_fk', t.companyId, t.accumulatedAccountId),
    accountFk('fa_categories_expense_account_fk', t.companyId, t.expenseAccountId),
  ],
);

export const assets = fixedAssets.table(
  'assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    categoryId: uuid('category_id').notNull(),
    status: assetStatus('status').notNull().default('draft'),
    acquisitionDate: date('acquisition_date', { mode: 'string' }).notNull(),
    inServiceDate: date('in_service_date', { mode: 'string' }).notNull(),
    cost: money('cost').notNull(),
    salvageValue: money('salvage_value').notNull().default('0'),
    method: depreciationMethod('method').notNull(),
    decliningFactor: numeric('declining_factor', { precision: 5, scale: 2 }).notNull().default('2'),
    usefulLifeMonths: integer('useful_life_months').notNull(),
    taxUsefulLifeMonths: integer('tax_useful_life_months').notNull(),
    openingAccumulatedDepreciation: money('opening_accumulated_depreciation').notNull().default('0'),
    openingTaxAccumulatedDepreciation: money('opening_tax_accumulated_depreciation').notNull().default('0'),
    /** 'YYYY-MM' */
    openingPeriod: text('opening_period'),
    location: text('location'),
    responsiblePerson: text('responsible_person'),
    description: text('description'),
    acquisitionEntryId: uuid('acquisition_entry_id'),
    acquisitionReversalEntryId: uuid('acquisition_reversal_entry_id'),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    activatedBy: uuid('activated_by').references(() => users.id),
    disposalDate: date('disposal_date', { mode: 'string' }),
    disposalType: disposalType('disposal_type'),
    disposalProceeds: money('disposal_proceeds'),
    disposalProceedsAccountId: uuid('disposal_proceeds_account_id'),
    disposalPartnerId: uuid('disposal_partner_id'),
    disposalGainLoss: money('disposal_gain_loss'),
    disposalReason: text('disposal_reason'),
    disposalEntryId: uuid('disposal_entry_id'),
    disposedBy: uuid('disposed_by').references(() => users.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('fa_assets_company_code_uq').on(t.companyId, t.code),
    unique('fa_assets_company_id_uq').on(t.companyId, t.id),
    index('fa_assets_company_status_idx').on(t.companyId, t.status),
    foreignKey({
      name: 'fa_assets_category_fk',
      columns: [t.companyId, t.categoryId],
      foreignColumns: [assetCategories.companyId, assetCategories.id],
    }),
    accountFk('fa_assets_proceeds_account_fk', t.companyId, t.disposalProceedsAccountId),
    foreignKey({
      name: 'fa_assets_disposal_partner_fk',
      columns: [t.companyId, t.disposalPartnerId],
      foreignColumns: [partners.companyId, partners.id],
    }),
    entryFk('fa_assets_acquisition_entry_fk', t.companyId, t.acquisitionEntryId),
    entryFk('fa_assets_acquisition_reversal_fk', t.companyId, t.acquisitionReversalEntryId),
    entryFk('fa_assets_disposal_entry_fk', t.companyId, t.disposalEntryId),
    check('fa_assets_cost_chk', sql`cost > 0 and salvage_value >= 0 and salvage_value < cost`),
    check('fa_assets_life_chk', sql`useful_life_months > 0 and tax_useful_life_months > 0`),
    check('fa_assets_dates_chk', sql`in_service_date >= acquisition_date`),
    check('fa_assets_disposed_chk', sql`(status = 'disposed') = (disposal_date is not null)`),
  ],
);

/** Сар бүрийн элэгдэл (компани даяар). Нэг сард нэг л posted run. */
export const depreciationRuns = fixedAssets.table(
  'depreciation_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    status: runStatus('status').notNull().default('posted'),
    totalAmount: money('total_amount').notNull(),
    totalTaxAmount: money('total_tax_amount').notNull(),
    journalEntryId: uuid('journal_entry_id'),
    reversalEntryId: uuid('reversal_entry_id'),
    postedAt: timestamp('posted_at', { withTimezone: true }).notNull().defaultNow(),
    postedBy: uuid('posted_by')
      .notNull()
      .references(() => users.id),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
  },
  (t) => [
    unique('fa_runs_company_id_uq').on(t.companyId, t.id),
    uniqueIndex('fa_runs_posted_month_uq').on(t.companyId, t.year, t.month).where(sql`status = 'posted'`),
    entryFk('fa_runs_entry_fk', t.companyId, t.journalEntryId),
    entryFk('fa_runs_reversal_fk', t.companyId, t.reversalEntryId),
    check('fa_runs_month_chk', sql`month between 1 and 12`),
  ],
);

export const depreciationLines = fixedAssets.table(
  'depreciation_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    runId: uuid('run_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    amount: money('amount').notNull(),
    taxAmount: money('tax_amount').notNull(),
    accumulatedAfter: money('accumulated_after').notNull(),
    taxAccumulatedAfter: money('tax_accumulated_after').notNull(),
  },
  (t) => [
    unique('fa_lines_run_asset_uq').on(t.runId, t.assetId),
    index('fa_lines_company_asset_idx').on(t.companyId, t.assetId),
    foreignKey({
      name: 'fa_lines_run_fk',
      columns: [t.companyId, t.runId],
      foreignColumns: [depreciationRuns.companyId, depreciationRuns.id],
    }),
    foreignKey({
      name: 'fa_lines_asset_fk',
      columns: [t.companyId, t.assetId],
      foreignColumns: [assets.companyId, assets.id],
    }),
    check('fa_lines_amount_chk', sql`amount >= 0 and tax_amount >= 0`),
  ],
);
