import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts, journalEntries } from './ledger';
import { companies, users } from './platform';
import { cashBankAccounts } from './treasury';

/**
 * Payroll schema (цалин) — эзэмшигч: payroll агентууд (Iteration 9).
 * Дүрэм: tenant хүснэгт бүр `company_id` (RLS), (company_id, id) composite FK. Мөнгө numeric(19,2).
 * `statutory_parameters` — ГЛОБАЛ (company_id-гүй → RLS-гүй, апп зөвхөн уншина; seed кодоор).
 */
export const payroll = pgSchema('payroll');

export const payrollRunStatus = payroll.enum('run_status', ['draft', 'posted', 'cancelled']);
export const orgUnitKind = payroll.enum('org_unit_kind', ['branch', 'department']);
export const residency = payroll.enum('residency', ['resident', 'non_resident']);

const money = (name: string) => numeric(name, { precision: 19, scale: 2 });
const rate = (name: string) => numeric(name, { precision: 7, scale: 4 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const companyId = () =>
  uuid('company_id')
    .notNull()
    .references(() => companies.id);
const accountFk = (name: string, company: AnyPgColumn, account: AnyPgColumn) =>
  foreignKey({ name, columns: [company, account], foreignColumns: [accounts.companyId, accounts.id] });
const entryFk = (name: string, company: AnyPgColumn, entry: AnyPgColumn) =>
  foreignKey({ name, columns: [company, entry], foreignColumns: [journalEntries.companyId, journalEntries.id] });

/** Хуулийн үзүүлэлт (хүчин төгөлдөр болох огноогоор). pit_brackets / pit_credits — PitBracket[] / PitCreditBracket[] */
export const statutoryParameters = payroll.table('statutory_parameters', {
  id: uuid('id').primaryKey().defaultRandom(),
  effectiveFrom: date('effective_from', { mode: 'string' }).notNull().unique(),
  minimumWage: money('minimum_wage').notNull(),
  ndshCeilingMultiplier: integer('ndsh_ceiling_multiplier').notNull(),
  employeeNdshRate: rate('employee_ndsh_rate').notNull(),
  employerNdshRate: rate('employer_ndsh_rate').notNull(),
  pitBrackets: jsonb('pit_brackets').notNull(),
  pitCredits: jsonb('pit_credits').notNull(),
  unverified: boolean('unverified').notNull().default(true),
  note: text('note'),
  createdAt: createdAt(),
});

export const payrollSettings = payroll.table(
  'settings',
  {
    companyId: uuid('company_id')
      .primaryKey()
      .references(() => companies.id),
    salaryExpenseAccountId: uuid('salary_expense_account_id'),
    employerNdshExpenseAccountId: uuid('employer_ndsh_expense_account_id'),
    salaryPayableAccountId: uuid('salary_payable_account_id'),
    ndshPayableAccountId: uuid('ndsh_payable_account_id'),
    pitPayableAccountId: uuid('pit_payable_account_id'),
    deductionAccountId: uuid('deduction_account_id'),
    /** Цалингийн урьдчилгааны данс (олголтод Дт, цалингийн бичилтэд Кт) */
    advanceAccountId: uuid('advance_account_id'),
    /** ҮОМШӨ-ийн ажил олгогчийн анхдагч хувь (0.5–2.5) */
    accidentRate: rate('accident_rate').notNull().default('0.5'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    accountFk('payroll_settings_salary_expense_fk', t.companyId, t.salaryExpenseAccountId),
    accountFk('payroll_settings_employer_ndsh_fk', t.companyId, t.employerNdshExpenseAccountId),
    accountFk('payroll_settings_salary_payable_fk', t.companyId, t.salaryPayableAccountId),
    accountFk('payroll_settings_ndsh_payable_fk', t.companyId, t.ndshPayableAccountId),
    accountFk('payroll_settings_pit_payable_fk', t.companyId, t.pitPayableAccountId),
    accountFk('payroll_settings_deduction_fk', t.companyId, t.deductionAccountId),
    accountFk('payroll_settings_advance_fk', t.companyId, t.advanceAccountId),
  ],
);

/**
 * Даатгуулагчийн төрөл (ГЛОБАЛ, огноотой; company_id-гүй → RLS-гүй, апп зөвхөн select/insert).
 * Эх сурвалж: НДЕГ «Ажил олгогчийн НДШ төлөлтийн тайланд бүртгэх даатгуулагчийн төрлийн код» (2025-10-13).
 * Хувь өөрчлөгдвөл шинэ effective_from-той мөр НЭМНЭ.
 */
export const insuredTypes = payroll.table(
  'insured_types',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    name: text('name').notNull(),
    /** 'wage' (ЦХТАО) | 'minimum_wage' (ХХД) */
    base: text('base').notNull(),
    pensionEmployer: rate('pension_employer').notNull(),
    pensionEmployee: rate('pension_employee').notNull(),
    benefitEmployer: rate('benefit_employer').notNull(),
    benefitEmployee: rate('benefit_employee').notNull(),
    unemploymentEmployer: rate('unemployment_employer').notNull(),
    unemploymentEmployee: rate('unemployment_employee').notNull(),
    healthEmployer: rate('health_employer').notNull(),
    healthEmployee: rate('health_employee').notNull(),
    /** ҮОМШӨ ажил олгогч төлөх эсэх */
    accident: boolean('accident').notNull(),
    source: text('source'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('payroll_insured_types_code_from_uq').on(t.code, t.effectiveFrom),
    check('payroll_insured_types_base_chk', sql`base in ('wage', 'minimum_wage')`),
  ],
);

/** Салбар / хэлтэс */
export const orgUnits = payroll.table(
  'org_units',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    kind: orgUnitKind('kind').notNull(),
    name: text('name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('payroll_org_units_company_kind_name_uq').on(t.companyId, t.kind, t.name),
    unique('payroll_org_units_company_id_uq').on(t.companyId, t.id),
  ],
);

export const employees = payroll.table(
  'employees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    code: text('code').notNull(),
    lastName: text('last_name').notNull(),
    firstName: text('first_name').notNull(),
    registrationNumber: text('registration_number').notNull(),
    position: text('position'),
    branchId: uuid('branch_id'),
    departmentId: uuid('department_id'),
    /** Даатгуулагчийн төрлийн код (insured_types.code) */
    insuredTypeCode: text('insured_type_code').notNull().default('01001'),
    /** ҮОМШӨ-ийн хувь; null = компанийн тохиргоо */
    accidentRate: rate('accident_rate'),
    residency: residency('residency').notNull().default('resident'),
    taxpayerNumber: text('taxpayer_number'),
    hireDate: date('hire_date', { mode: 'string' }).notNull(),
    terminationDate: date('termination_date', { mode: 'string' }),
    baseSalary: money('base_salary').notNull(),
    ndshInsured: boolean('ndsh_insured').notNull().default(true),
    pitCreditEligible: boolean('pit_credit_eligible').notNull().default(true),
    bankName: text('bank_name'),
    bankAccount: text('bank_account'),
    phone: text('phone'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('payroll_employees_company_code_uq').on(t.companyId, t.code),
    unique('payroll_employees_company_regno_uq').on(t.companyId, t.registrationNumber),
    unique('payroll_employees_company_id_uq').on(t.companyId, t.id),
    check('payroll_employees_salary_chk', sql`base_salary >= 0`),
    check('payroll_employees_dates_chk', sql`termination_date is null or termination_date >= hire_date`),
    foreignKey({
      name: 'payroll_employees_branch_fk',
      columns: [t.companyId, t.branchId],
      foreignColumns: [orgUnits.companyId, orgUnits.id],
    }),
    foreignKey({
      name: 'payroll_employees_department_fk',
      columns: [t.companyId, t.departmentId],
      foreignColumns: [orgUnits.companyId, orgUnits.id],
    }),
  ],
);

export const payrollRuns = payroll.table(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    status: payrollRunStatus('status').notNull().default('draft'),
    scheduledDays: integer('scheduled_days').notNull(),
    /** Тооцоонд хэрэглэсэн PayrollParameters (snapshot) */
    parameters: jsonb('parameters').notNull(),
    /** Тооцоонд хэрэглэсэн InsuredType[] (snapshot) */
    insuredTypes: jsonb('insured_types').notNull().default(sql`'[]'::jsonb`),
    journalEntryId: uuid('journal_entry_id'),
    reversalEntryId: uuid('reversal_entry_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('payroll_runs_company_id_uq').on(t.companyId, t.id),
    /** Сард нэг идэвхтэй (draft/posted) run */
    uniqueIndex('payroll_runs_active_month_uq').on(t.companyId, t.year, t.month).where(sql`status <> 'cancelled'`),
    entryFk('payroll_runs_entry_fk', t.companyId, t.journalEntryId),
    entryFk('payroll_runs_reversal_fk', t.companyId, t.reversalEntryId),
    check('payroll_runs_month_chk', sql`month between 1 and 12 and scheduled_days between 1 and 31`),
  ],
);

/** Мөр бүр ажилтны snapshot (нэр, РД, албан тушаал, үндсэн цалин, даатгал/хөнгөлөлтийн тэмдэг) хадгална */
export const payrollLines = payroll.table(
  'run_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    runId: uuid('run_id').notNull(),
    employeeId: uuid('employee_id').notNull(),
    employeeCode: text('employee_code').notNull(),
    employeeName: text('employee_name').notNull(),
    registrationNumber: text('registration_number').notNull(),
    position: text('position'),
    ndshInsured: boolean('ndsh_insured').notNull(),
    pitCreditEligible: boolean('pit_credit_eligible').notNull(),
    baseSalary: money('base_salary').notNull(),
    workedDays: numeric('worked_days', { precision: 5, scale: 2 }).notNull(),
    earned: money('earned').notNull(),
    overtime: money('overtime').notNull().default('0'),
    bonus: money('bonus').notNull().default('0'),
    otherAdditions: money('other_additions').notNull().default('0'),
    /** Ээлжийн амралт (Iteration 18): өдөр, дундаж өдрийн цалин (snapshot), олговор */
    vacationDays: numeric('vacation_days').notNull().default('0'),
    averageDailyWage: numeric('average_daily_wage', { precision: 18, scale: 2 }).default('0'),
    vacationPay: numeric('vacation_pay', { precision: 18, scale: 2 }).default('0'),
    gross: money('gross').notNull(),
    ndshBase: money('ndsh_base').notNull(),
    insuredTypeCode: text('insured_type_code').notNull().default('01001'),
    accidentRate: rate('accident_rate').notNull().default('0.5'),
    /** NdshBreakdown (бүрэлдэхүүн тус бүрийн дүн) */
    ndshBreakdown: jsonb('ndsh_breakdown').notNull().default(sql`'{}'::jsonb`),
    employeeNdsh: money('employee_ndsh').notNull(),
    employerNdsh: money('employer_ndsh').notNull(),
    pitBeforeCredit: money('pit_before_credit').notNull(),
    pitCredit: money('pit_credit').notNull(),
    pit: money('pit').notNull(),
    advance: money('advance').notNull().default('0'),
    otherDeductions: money('other_deductions').notNull().default('0'),
    net: money('net').notNull(),
    note: text('note'),
  },
  (t) => [
    unique('payroll_lines_run_employee_uq').on(t.runId, t.employeeId),
    index('payroll_lines_company_employee_idx').on(t.companyId, t.employeeId),
    foreignKey({
      name: 'payroll_lines_run_fk',
      columns: [t.companyId, t.runId],
      foreignColumns: [payrollRuns.companyId, payrollRuns.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'payroll_lines_employee_fk',
      columns: [t.companyId, t.employeeId],
      foreignColumns: [employees.companyId, employees.id],
    }),
    check('payroll_lines_net_chk', sql`net >= 0 and gross >= 0`),
  ],
);

export const payrollAdvanceStatus = payroll.enum('advance_status', ['posted', 'cancelled']);

/** Цалингийн урьдчилгаа олголт (Iteration 21): нэг журнал, олон ажилтан */
export const payrollAdvances = payroll.table(
  'advances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    date: date('date', { mode: 'string' }).notNull(),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    cashBankAccountId: uuid('cash_bank_account_id').notNull(),
    description: text('description'),
    status: payrollAdvanceStatus('status').notNull().default('posted'),
    journalEntryId: uuid('journal_entry_id'),
    reversalEntryId: uuid('reversal_entry_id'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('payroll_advances_company_id_uq').on(t.companyId, t.id),
    index('payroll_advances_company_month_idx').on(t.companyId, t.year, t.month),
    check('payroll_advances_month_chk', sql`month between 1 and 12`),
    foreignKey({
      name: 'payroll_advances_cash_bank_fk',
      columns: [t.companyId, t.cashBankAccountId],
      foreignColumns: [cashBankAccounts.companyId, cashBankAccounts.id],
    }),
    entryFk('payroll_advances_entry_fk', t.companyId, t.journalEntryId),
    entryFk('payroll_advances_reversal_fk', t.companyId, t.reversalEntryId),
  ],
);

export const payrollAdvanceLines = payroll.table(
  'advance_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    advanceId: uuid('advance_id').notNull(),
    employeeId: uuid('employee_id').notNull(),
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
  },
  (t) => [
    unique('payroll_advance_lines_advance_employee_uq').on(t.advanceId, t.employeeId),
    index('payroll_advance_lines_company_employee_idx').on(t.companyId, t.employeeId),
    foreignKey({
      name: 'payroll_advance_lines_advance_fk',
      columns: [t.companyId, t.advanceId],
      foreignColumns: [payrollAdvances.companyId, payrollAdvances.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'payroll_advance_lines_employee_fk',
      columns: [t.companyId, t.employeeId],
      foreignColumns: [employees.companyId, employees.id],
    }),
    check('payroll_advance_lines_amount_chk', sql`amount > 0`),
  ],
);
