CREATE TYPE "treasury"."bank_rule_direction" AS ENUM('in', 'out', 'any');--> statement-breakpoint
CREATE TYPE "treasury"."statement_line_status" AS ENUM('new', 'posted', 'ignored');--> statement-breakpoint
CREATE TABLE "treasury"."bank_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"keyword" text NOT NULL,
	"direction" "treasury"."bank_rule_direction" DEFAULT 'any' NOT NULL,
	"template_id" uuid,
	"counter_account_id" uuid,
	"partner_id" uuid,
	"priority" integer DEFAULT 100 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_rules_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "bank_rules_target_chk" CHECK (template_id is not null or counter_account_id is not null)
);
--> statement-breakpoint
CREATE TABLE "treasury"."bank_statement_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"cash_bank_account_id" uuid NOT NULL,
	"file_name" text DEFAULT '' NOT NULL,
	"line_count" integer DEFAULT 0 NOT NULL,
	"duplicate_count" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_statement_imports_company_id_uq" UNIQUE("company_id","id")
);
--> statement-breakpoint
CREATE TABLE "treasury"."bank_statement_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"cash_bank_account_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(19, 2) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"reference" text,
	"counterparty_name" text,
	"counterparty_account" text,
	"hash" text NOT NULL,
	"status" "treasury"."statement_line_status" DEFAULT 'new' NOT NULL,
	"cash_document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_statement_lines_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "bank_statement_lines_account_hash_uq" UNIQUE("company_id","cash_bank_account_id","hash"),
	CONSTRAINT "bank_statement_lines_amount_chk" CHECK (amount <> 0)
);
--> statement-breakpoint
ALTER TABLE "partners"."partners" ADD COLUMN "bank_accounts" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "treasury"."cash_bank_accounts" ADD COLUMN "import_profile" jsonb;--> statement-breakpoint
ALTER TABLE "treasury"."bank_rules" ADD CONSTRAINT "bank_rules_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_rules" ADD CONSTRAINT "bank_rules_template_fk" FOREIGN KEY ("company_id","template_id") REFERENCES "treasury"."transaction_templates"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_rules" ADD CONSTRAINT "bank_rules_account_fk" FOREIGN KEY ("company_id","counter_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_rules" ADD CONSTRAINT "bank_rules_partner_fk" FOREIGN KEY ("company_id","partner_id") REFERENCES "partners"."partners"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_statement_imports" ADD CONSTRAINT "bank_statement_imports_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_statement_imports" ADD CONSTRAINT "bank_statement_imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_statement_imports" ADD CONSTRAINT "bank_statement_imports_account_fk" FOREIGN KEY ("company_id","cash_bank_account_id") REFERENCES "treasury"."cash_bank_accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_import_fk" FOREIGN KEY ("company_id","import_id") REFERENCES "treasury"."bank_statement_imports"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_account_fk" FOREIGN KEY ("company_id","cash_bank_account_id") REFERENCES "treasury"."cash_bank_accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury"."bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_cash_doc_fk" FOREIGN KEY ("company_id","cash_document_id") REFERENCES "treasury"."cash_documents"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_statement_lines_account_status_idx" ON "treasury"."bank_statement_lines" USING btree ("company_id","cash_bank_account_id","status","date");