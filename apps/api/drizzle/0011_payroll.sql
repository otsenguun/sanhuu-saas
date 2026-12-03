CREATE SCHEMA "payroll";
--> statement-breakpoint
CREATE TYPE "payroll"."run_status" AS ENUM('draft', 'posted', 'cancelled');--> statement-breakpoint
ALTER TYPE "ledger"."entry_source" ADD VALUE 'payroll';--> statement-breakpoint
CREATE TABLE "payroll"."employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"last_name" text NOT NULL,
	"first_name" text NOT NULL,
	"registration_number" text NOT NULL,
	"position" text,
	"department" text,
	"hire_date" date NOT NULL,
	"termination_date" date,
	"base_salary" numeric(19, 2) NOT NULL,
	"ndsh_insured" boolean DEFAULT true NOT NULL,
	"pit_credit_eligible" boolean DEFAULT true NOT NULL,
	"bank_name" text,
	"bank_account" text,
	"phone" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_employees_company_code_uq" UNIQUE("company_id","code"),
	CONSTRAINT "payroll_employees_company_regno_uq" UNIQUE("company_id","registration_number"),
	CONSTRAINT "payroll_employees_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "payroll_employees_salary_chk" CHECK (base_salary >= 0),
	CONSTRAINT "payroll_employees_dates_chk" CHECK (termination_date is null or termination_date >= hire_date)
);
--> statement-breakpoint
CREATE TABLE "payroll"."run_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"employee_code" text NOT NULL,
	"employee_name" text NOT NULL,
	"registration_number" text NOT NULL,
	"position" text,
	"ndsh_insured" boolean NOT NULL,
	"pit_credit_eligible" boolean NOT NULL,
	"base_salary" numeric(19, 2) NOT NULL,
	"worked_days" numeric(5, 2) NOT NULL,
	"earned" numeric(19, 2) NOT NULL,
	"overtime" numeric(19, 2) DEFAULT '0' NOT NULL,
	"bonus" numeric(19, 2) DEFAULT '0' NOT NULL,
	"other_additions" numeric(19, 2) DEFAULT '0' NOT NULL,
	"gross" numeric(19, 2) NOT NULL,
	"ndsh_base" numeric(19, 2) NOT NULL,
	"employee_ndsh" numeric(19, 2) NOT NULL,
	"employer_ndsh" numeric(19, 2) NOT NULL,
	"pit_before_credit" numeric(19, 2) NOT NULL,
	"pit_credit" numeric(19, 2) NOT NULL,
	"pit" numeric(19, 2) NOT NULL,
	"advance" numeric(19, 2) DEFAULT '0' NOT NULL,
	"other_deductions" numeric(19, 2) DEFAULT '0' NOT NULL,
	"net" numeric(19, 2) NOT NULL,
	"note" text,
	CONSTRAINT "payroll_lines_run_employee_uq" UNIQUE("run_id","employee_id"),
	CONSTRAINT "payroll_lines_net_chk" CHECK (net >= 0 and gross >= 0)
);
--> statement-breakpoint
CREATE TABLE "payroll"."runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"status" "payroll"."run_status" DEFAULT 'draft' NOT NULL,
	"scheduled_days" integer NOT NULL,
	"parameters" jsonb NOT NULL,
	"employer_ndsh_rate" numeric(7, 4) NOT NULL,
	"journal_entry_id" uuid,
	"reversal_entry_id" uuid,
	"created_by" uuid NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_runs_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "payroll_runs_month_chk" CHECK (month between 1 and 12 and scheduled_days between 1 and 31)
);
--> statement-breakpoint
CREATE TABLE "payroll"."settings" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"salary_expense_account_id" uuid,
	"employer_ndsh_expense_account_id" uuid,
	"salary_payable_account_id" uuid,
	"ndsh_payable_account_id" uuid,
	"pit_payable_account_id" uuid,
	"deduction_account_id" uuid,
	"employer_ndsh_rate" numeric(7, 4),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll"."statutory_parameters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"effective_from" date NOT NULL,
	"minimum_wage" numeric(19, 2) NOT NULL,
	"ndsh_ceiling_multiplier" integer NOT NULL,
	"employee_ndsh_rate" numeric(7, 4) NOT NULL,
	"employer_ndsh_rate" numeric(7, 4) NOT NULL,
	"pit_brackets" jsonb NOT NULL,
	"pit_credits" jsonb NOT NULL,
	"unverified" boolean DEFAULT true NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "statutory_parameters_effective_from_unique" UNIQUE("effective_from")
);
--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD CONSTRAINT "employees_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD CONSTRAINT "run_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD CONSTRAINT "payroll_lines_run_fk" FOREIGN KEY ("company_id","run_id") REFERENCES "payroll"."runs"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD CONSTRAINT "payroll_lines_employee_fk" FOREIGN KEY ("company_id","employee_id") REFERENCES "payroll"."employees"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."runs" ADD CONSTRAINT "runs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."runs" ADD CONSTRAINT "runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."runs" ADD CONSTRAINT "runs_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."runs" ADD CONSTRAINT "runs_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."runs" ADD CONSTRAINT "payroll_runs_entry_fk" FOREIGN KEY ("company_id","journal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."runs" ADD CONSTRAINT "payroll_runs_reversal_fk" FOREIGN KEY ("company_id","reversal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "settings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "payroll_settings_salary_expense_fk" FOREIGN KEY ("company_id","salary_expense_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "payroll_settings_employer_ndsh_fk" FOREIGN KEY ("company_id","employer_ndsh_expense_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "payroll_settings_salary_payable_fk" FOREIGN KEY ("company_id","salary_payable_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "payroll_settings_ndsh_payable_fk" FOREIGN KEY ("company_id","ndsh_payable_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "payroll_settings_pit_payable_fk" FOREIGN KEY ("company_id","pit_payable_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "payroll_settings_deduction_fk" FOREIGN KEY ("company_id","deduction_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_lines_company_employee_idx" ON "payroll"."run_lines" USING btree ("company_id","employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_runs_active_month_uq" ON "payroll"."runs" USING btree ("company_id","year","month") WHERE status <> 'cancelled';