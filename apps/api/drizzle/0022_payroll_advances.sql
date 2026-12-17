CREATE TYPE "payroll"."advance_status" AS ENUM('posted', 'cancelled');--> statement-breakpoint
CREATE TABLE "payroll"."advance_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"advance_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	CONSTRAINT "payroll_advance_lines_advance_employee_uq" UNIQUE("advance_id","employee_id"),
	CONSTRAINT "payroll_advance_lines_amount_chk" CHECK (amount > 0)
);
--> statement-breakpoint
CREATE TABLE "payroll"."advances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"date" date NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"cash_bank_account_id" uuid NOT NULL,
	"description" text,
	"status" "payroll"."advance_status" DEFAULT 'posted' NOT NULL,
	"journal_entry_id" uuid,
	"reversal_entry_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_advances_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "payroll_advances_month_chk" CHECK (month between 1 and 12)
);
--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD COLUMN "advance_account_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll"."advance_lines" ADD CONSTRAINT "advance_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."advance_lines" ADD CONSTRAINT "payroll_advance_lines_advance_fk" FOREIGN KEY ("company_id","advance_id") REFERENCES "payroll"."advances"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."advance_lines" ADD CONSTRAINT "payroll_advance_lines_employee_fk" FOREIGN KEY ("company_id","employee_id") REFERENCES "payroll"."employees"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."advances" ADD CONSTRAINT "advances_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."advances" ADD CONSTRAINT "advances_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."advances" ADD CONSTRAINT "payroll_advances_cash_bank_fk" FOREIGN KEY ("company_id","cash_bank_account_id") REFERENCES "treasury"."cash_bank_accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."advances" ADD CONSTRAINT "payroll_advances_entry_fk" FOREIGN KEY ("company_id","journal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."advances" ADD CONSTRAINT "payroll_advances_reversal_fk" FOREIGN KEY ("company_id","reversal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_advance_lines_company_employee_idx" ON "payroll"."advance_lines" USING btree ("company_id","employee_id");--> statement-breakpoint
CREATE INDEX "payroll_advances_company_month_idx" ON "payroll"."advances" USING btree ("company_id","year","month");--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD CONSTRAINT "payroll_settings_advance_fk" FOREIGN KEY ("company_id","advance_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
UPDATE "payroll"."settings" SET "advance_account_id" = "salary_payable_account_id" WHERE "advance_account_id" IS NULL;
