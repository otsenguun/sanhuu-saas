CREATE SCHEMA "platform";
--> statement-breakpoint
CREATE SCHEMA "ledger";
--> statement-breakpoint
CREATE TYPE "platform"."company_role" AS ENUM('owner', 'chief_accountant', 'accountant', 'cashier', 'viewer');--> statement-breakpoint
CREATE TYPE "ledger"."account_type" AS ENUM('asset', 'liability', 'equity', 'revenue', 'expense');--> statement-breakpoint
CREATE TYPE "ledger"."entry_status" AS ENUM('draft', 'posted', 'reversed');--> statement-breakpoint
CREATE TYPE "ledger"."normal_balance" AS ENUM('debit', 'credit');--> statement-breakpoint
CREATE TYPE "ledger"."period_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TABLE "platform"."companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"registration_number" text NOT NULL,
	"is_vat_payer" boolean DEFAULT false NOT NULL,
	"fiscal_year_start_month" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform"."company_users" (
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "platform"."company_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_users_company_id_user_id_pk" PRIMARY KEY("company_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "platform"."refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refresh_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "platform"."users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "ledger"."accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"type" "ledger"."account_type" NOT NULL,
	"normal_balance" "ledger"."normal_balance" NOT NULL,
	"parent_id" uuid,
	"is_group" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_company_code_uq" UNIQUE("company_id","code"),
	CONSTRAINT "accounts_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "accounts_parent_not_self_chk" CHECK (parent_id is null or parent_id <> id)
);
--> statement-breakpoint
CREATE TABLE "ledger"."fiscal_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"status" "ledger"."period_status" DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fiscal_periods_company_year_month_uq" UNIQUE("company_id","year","month"),
	CONSTRAINT "fiscal_periods_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "fiscal_periods_month_chk" CHECK (month between 1 and 12),
	CONSTRAINT "fiscal_periods_dates_chk" CHECK (start_date <= end_date)
);
--> statement-breakpoint
CREATE TABLE "ledger"."journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text,
	"date" date NOT NULL,
	"description" text NOT NULL,
	"reference" text,
	"status" "ledger"."entry_status" DEFAULT 'draft' NOT NULL,
	"period_id" uuid,
	"reversal_of_id" uuid,
	"reversed_by_id" uuid,
	"created_by" uuid NOT NULL,
	"posted_by" uuid,
	"posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_entries_company_number_uq" UNIQUE("company_id","number"),
	CONSTRAINT "journal_entries_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "journal_entries_number_status_chk" CHECK ((status = 'draft') = (number is null)),
	CONSTRAINT "journal_entries_posted_fields_chk" CHECK (status = 'draft' or (posted_at is not null and posted_by is not null and period_id is not null)),
	CONSTRAINT "journal_entries_reversed_chk" CHECK ((status = 'reversed') = (reversed_by_id is not null))
);
--> statement-breakpoint
CREATE TABLE "ledger"."journal_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"account_id" uuid NOT NULL,
	"debit" numeric(19, 2) DEFAULT '0' NOT NULL,
	"credit" numeric(19, 2) DEFAULT '0' NOT NULL,
	"description" text,
	CONSTRAINT "journal_lines_entry_line_uq" UNIQUE("entry_id","line_no"),
	CONSTRAINT "journal_lines_debit_nonneg_chk" CHECK (debit >= 0),
	CONSTRAINT "journal_lines_credit_nonneg_chk" CHECK (credit >= 0),
	CONSTRAINT "journal_lines_one_side_chk" CHECK ((debit = 0) <> (credit = 0))
);
--> statement-breakpoint
CREATE TABLE "ledger"."journal_number_sequences" (
	"company_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "journal_number_sequences_pk" PRIMARY KEY("company_id","year")
);
--> statement-breakpoint
ALTER TABLE "platform"."company_users" ADD CONSTRAINT "company_users_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."company_users" ADD CONSTRAINT "company_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."accounts" ADD CONSTRAINT "accounts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."accounts" ADD CONSTRAINT "accounts_parent_fk" FOREIGN KEY ("company_id","parent_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."fiscal_periods" ADD CONSTRAINT "fiscal_periods_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."fiscal_periods" ADD CONSTRAINT "fiscal_periods_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_entries" ADD CONSTRAINT "journal_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_entries" ADD CONSTRAINT "journal_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_entries" ADD CONSTRAINT "journal_entries_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_entries" ADD CONSTRAINT "journal_entries_period_fk" FOREIGN KEY ("company_id","period_id") REFERENCES "ledger"."fiscal_periods"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_entries" ADD CONSTRAINT "journal_entries_reversal_of_fk" FOREIGN KEY ("company_id","reversal_of_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_entries" ADD CONSTRAINT "journal_entries_reversed_by_fk" FOREIGN KEY ("company_id","reversed_by_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_lines" ADD CONSTRAINT "journal_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_lines" ADD CONSTRAINT "journal_lines_entry_fk" FOREIGN KEY ("company_id","entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_lines" ADD CONSTRAINT "journal_lines_account_fk" FOREIGN KEY ("company_id","account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."journal_number_sequences" ADD CONSTRAINT "journal_number_sequences_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_users_user_id_index" ON "platform"."company_users" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "refresh_tokens_user_id_index" ON "platform"."refresh_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "accounts_company_parent_idx" ON "ledger"."accounts" USING btree ("company_id","parent_id");--> statement-breakpoint
CREATE INDEX "fiscal_periods_company_dates_idx" ON "ledger"."fiscal_periods" USING btree ("company_id","start_date","end_date");--> statement-breakpoint
CREATE INDEX "journal_entries_company_date_idx" ON "ledger"."journal_entries" USING btree ("company_id","date");--> statement-breakpoint
CREATE INDEX "journal_entries_company_status_date_idx" ON "ledger"."journal_entries" USING btree ("company_id","status","date");--> statement-breakpoint
CREATE INDEX "journal_lines_company_account_idx" ON "ledger"."journal_lines" USING btree ("company_id","account_id");