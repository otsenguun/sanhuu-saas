CREATE TABLE "ledger"."recurring_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"reference" text,
	"frequency" text NOT NULL,
	"day_of_month" integer NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"auto_post" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"next_date" date,
	"last_generated_date" date,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_entries_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "recurring_entries_day_chk" CHECK (day_of_month between 1 and 31),
	CONSTRAINT "recurring_entries_frequency_chk" CHECK (frequency in ('monthly', 'quarterly', 'yearly')),
	CONSTRAINT "recurring_entries_dates_chk" CHECK (end_date is null or end_date >= start_date)
);
--> statement-breakpoint
CREATE TABLE "ledger"."recurring_entry_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"recurring_entry_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"account_id" uuid NOT NULL,
	"debit" numeric(19, 2) DEFAULT '0' NOT NULL,
	"credit" numeric(19, 2) DEFAULT '0' NOT NULL,
	"description" text,
	"partner_id" uuid,
	CONSTRAINT "recurring_entry_lines_entry_line_uq" UNIQUE("recurring_entry_id","line_no"),
	CONSTRAINT "recurring_entry_lines_debit_nonneg_chk" CHECK (debit >= 0),
	CONSTRAINT "recurring_entry_lines_credit_nonneg_chk" CHECK (credit >= 0),
	CONSTRAINT "recurring_entry_lines_one_side_chk" CHECK ((debit = 0) <> (credit = 0))
);
--> statement-breakpoint
CREATE TABLE "ledger"."recurring_entry_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"recurring_entry_id" uuid NOT NULL,
	"occurrence_date" date NOT NULL,
	"journal_entry_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_entry_runs_occurrence_uq" UNIQUE("company_id","recurring_entry_id","occurrence_date")
);
--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entries" ADD CONSTRAINT "recurring_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entries" ADD CONSTRAINT "recurring_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entry_lines" ADD CONSTRAINT "recurring_entry_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entry_lines" ADD CONSTRAINT "recurring_entry_lines_entry_fk" FOREIGN KEY ("company_id","recurring_entry_id") REFERENCES "ledger"."recurring_entries"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entry_lines" ADD CONSTRAINT "recurring_entry_lines_account_fk" FOREIGN KEY ("company_id","account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entry_lines" ADD CONSTRAINT "recurring_entry_lines_partner_fk" FOREIGN KEY ("company_id","partner_id") REFERENCES "partners"."partners"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entry_runs" ADD CONSTRAINT "recurring_entry_runs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entry_runs" ADD CONSTRAINT "recurring_entry_runs_entry_fk" FOREIGN KEY ("company_id","recurring_entry_id") REFERENCES "ledger"."recurring_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."recurring_entry_runs" ADD CONSTRAINT "recurring_entry_runs_journal_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "ledger"."journal_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recurring_entries_company_active_idx" ON "ledger"."recurring_entries" USING btree ("company_id","is_active");--> statement-breakpoint
CREATE INDEX "recurring_entry_lines_company_account_idx" ON "ledger"."recurring_entry_lines" USING btree ("company_id","account_id");--> statement-breakpoint
CREATE INDEX "recurring_entry_runs_journal_idx" ON "ledger"."recurring_entry_runs" USING btree ("company_id","journal_entry_id");