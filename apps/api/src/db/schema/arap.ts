import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, numeric, pgSchema, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { accounts, journalLines } from './ledger';
import { partners } from './partners';
import { companies, users } from './platform';

/**
 * Авлага/өглөгийн нээлттэй тооцоо (arap) — эзэмшигч: arap агент (Iteration 10).
 * Нээлттэй мөр = ledger.accounts.partner_ledger тэмдэгтэй дансны, харилцагчтай, батлагдсан бичилтийн journal line.
 * Тулгалт (settlement) нь ижил харилцагч × ижил дансны Дт мөрийг Кт мөртэй `amount`-аар хаана.
 * Мөрийн үлдэгдэл = |debit − credit| − Σ settlements.amount (тухайн мөр оролцсон).
 * Нэхэмжлэх ↔ мөнгөн баримтын хуучин тулгалт (invoicing.payment_allocations) энд шилжсэн (kind='allocation').
 */
export const arap = pgSchema('arap');

export const settlementKind = arap.enum('settlement_kind', ['manual', 'auto', 'allocation', 'reversal']);

export const settlements = arap.table(
  'settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    partnerId: uuid('partner_id').notNull(),
    accountId: uuid('account_id').notNull(),
    debitLineId: uuid('debit_line_id').notNull(),
    creditLineId: uuid('credit_line_id').notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    /** Тулгалтын огноо = хоёр мөрийн хожуу огноо (мэдээллийн) */
    date: date('date', { mode: 'string' }).notNull(),
    kind: settlementKind('kind').notNull().default('manual'),
    /** reversal (системийн) үед null */
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('arap_settlements_company_id_uq').on(t.companyId, t.id),
    index('arap_settlements_debit_idx').on(t.companyId, t.debitLineId),
    index('arap_settlements_credit_idx').on(t.companyId, t.creditLineId),
    index('arap_settlements_partner_idx').on(t.companyId, t.partnerId),
    foreignKey({
      name: 'arap_settlements_debit_line_fk',
      columns: [t.companyId, t.debitLineId],
      foreignColumns: [journalLines.companyId, journalLines.id],
    }),
    foreignKey({
      name: 'arap_settlements_credit_line_fk',
      columns: [t.companyId, t.creditLineId],
      foreignColumns: [journalLines.companyId, journalLines.id],
    }),
    foreignKey({
      name: 'arap_settlements_partner_fk',
      columns: [t.companyId, t.partnerId],
      foreignColumns: [partners.companyId, partners.id],
    }),
    foreignKey({
      name: 'arap_settlements_account_fk',
      columns: [t.companyId, t.accountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }),
    check('arap_settlements_amount_chk', sql`amount > 0`),
    check('arap_settlements_lines_chk', sql`debit_line_id <> credit_line_id`),
  ],
);
