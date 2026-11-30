CREATE SCHEMA "invoicing";
--> statement-breakpoint
CREATE TYPE "invoicing"."invoice_kind" AS ENUM('sales', 'purchase');--> statement-breakpoint
CREATE TYPE "invoicing"."invoice_status" AS ENUM('draft', 'posted', 'cancelled');--> statement-breakpoint
CREATE TYPE "invoicing"."vat_treatment" AS ENUM('standard', 'zero', 'exempt', 'none');--> statement-breakpoint
ALTER TYPE "ledger"."entry_source" ADD VALUE 'invoicing';--> statement-breakpoint
CREATE TABLE "invoicing"."invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"description" text NOT NULL,
	"account_id" uuid NOT NULL,
	"quantity" numeric(19, 4) NOT NULL,
	"unit_price" numeric(19, 2) NOT NULL,
	"vat_treatment" "invoicing"."vat_treatment" NOT NULL,
	"vat_rate" numeric(7, 4) NOT NULL,
	"net_amount" numeric(19, 2) NOT NULL,
	"vat_amount" numeric(19, 2) NOT NULL,
	"total_amount" numeric(19, 2) NOT NULL,
	CONSTRAINT "invoice_lines_invoice_line_uq" UNIQUE("invoice_id","line_no"),
	CONSTRAINT "invoice_lines_amounts_chk" CHECK (quantity > 0 and unit_price > 0 and net_amount > 0 and vat_amount >= 0),
	CONSTRAINT "invoice_lines_total_chk" CHECK (total_amount = net_amount + vat_amount)
);
--> statement-breakpoint
CREATE TABLE "invoicing"."invoice_number_sequences" (
	"company_id" uuid NOT NULL,
	"series" text NOT NULL,
	"year" integer NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "invoice_number_sequences_pk" PRIMARY KEY("company_id","series","year")
);
--> statement-breakpoint
CREATE TABLE "invoicing"."invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" "invoicing"."invoice_kind" NOT NULL,
	"number" text,
	"status" "invoicing"."invoice_status" DEFAULT 'draft' NOT NULL,
	"partner_id" uuid NOT NULL,
	"date" date NOT NULL,
	"due_date" date NOT NULL,
	"reference" text,
	"supplier_invoice_number" text,
	"description" text,
	"net_amount" numeric(19, 2) NOT NULL,
	"vat_amount" numeric(19, 2) NOT NULL,
	"total_amount" numeric(19, 2) NOT NULL,
	"vat_deductible" boolean DEFAULT true NOT NULL,
	"party_account_id" uuid,
	"journal_entry_id" uuid,
	"reversal_entry_id" uuid,
	"cancel_date" date,
	"cancel_reason" text,
	"created_by" uuid NOT NULL,
	"posted_by" uuid,
	"posted_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_company_number_uq" UNIQUE("company_id","number"),
	CONSTRAINT "invoices_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "invoices_amounts_chk" CHECK (net_amount >= 0 and vat_amount >= 0 and total_amount = net_amount + vat_amount),
	CONSTRAINT "invoices_due_date_chk" CHECK (due_date >= date),
	CONSTRAINT "invoices_number_status_chk" CHECK ((status = 'draft') = (number is null)),
	CONSTRAINT "invoices_posted_fields_chk" CHECK ((status = 'draft') = (journal_entry_id is null) and (status = 'draft') = (party_account_id is null)),
	CONSTRAINT "invoices_cancel_chk" CHECK ((status = 'cancelled') = (reversal_entry_id is not null and cancel_date is not null)),
	CONSTRAINT "invoices_supplier_no_chk" CHECK (kind = 'purchase' or supplier_invoice_number is null)
);
--> statement-breakpoint
CREATE TABLE "invoicing"."invoicing_settings" (
	"company_id" uuid NOT NULL,
	"ar_account_id" uuid,
	"ap_account_id" uuid,
	"output_vat_account_id" uuid,
	"input_vat_account_id" uuid,
	"default_revenue_account_id" uuid,
	"default_expense_account_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoicing_settings_pk" PRIMARY KEY("company_id")
);
--> statement-breakpoint
CREATE TABLE "invoicing"."payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"cash_document_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"amount" numeric(19, 2) NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_allocations_doc_invoice_uq" UNIQUE("company_id","cash_document_id","invoice_id"),
	CONSTRAINT "payment_allocations_amount_pos_chk" CHECK (amount > 0)
);
--> statement-breakpoint
CREATE TABLE "invoicing"."tax_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"rate" numeric(7, 4) NOT NULL,
	"effective_from" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rates_code_from_uq" UNIQUE("code","effective_from"),
	CONSTRAINT "tax_rates_rate_chk" CHECK (rate >= 0 and rate < 100)
);
--> statement-breakpoint
ALTER TABLE "invoicing"."invoice_lines" ADD CONSTRAINT "invoice_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_fk" FOREIGN KEY ("company_id","invoice_id") REFERENCES "invoicing"."invoices"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoice_lines" ADD CONSTRAINT "invoice_lines_account_fk" FOREIGN KEY ("company_id","account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoice_number_sequences" ADD CONSTRAINT "invoice_number_sequences_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_partner_fk" FOREIGN KEY ("company_id","partner_id") REFERENCES "partners"."partners"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_party_account_fk" FOREIGN KEY ("company_id","party_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_journal_entry_fk" FOREIGN KEY ("company_id","journal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_reversal_entry_fk" FOREIGN KEY ("company_id","reversal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoicing_settings" ADD CONSTRAINT "invoicing_settings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoicing_settings" ADD CONSTRAINT "invoicing_settings_ar_fk" FOREIGN KEY ("company_id","ar_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoicing_settings" ADD CONSTRAINT "invoicing_settings_ap_fk" FOREIGN KEY ("company_id","ap_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoicing_settings" ADD CONSTRAINT "invoicing_settings_output_vat_fk" FOREIGN KEY ("company_id","output_vat_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoicing_settings" ADD CONSTRAINT "invoicing_settings_input_vat_fk" FOREIGN KEY ("company_id","input_vat_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoicing_settings" ADD CONSTRAINT "invoicing_settings_revenue_fk" FOREIGN KEY ("company_id","default_revenue_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoicing_settings" ADD CONSTRAINT "invoicing_settings_expense_fk" FOREIGN KEY ("company_id","default_expense_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."payment_allocations" ADD CONSTRAINT "payment_allocations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."payment_allocations" ADD CONSTRAINT "payment_allocations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."payment_allocations" ADD CONSTRAINT "payment_allocations_cash_document_fk" FOREIGN KEY ("company_id","cash_document_id") REFERENCES "treasury"."cash_documents"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_fk" FOREIGN KEY ("company_id","invoice_id") REFERENCES "invoicing"."invoices"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_lines_company_invoice_idx" ON "invoicing"."invoice_lines" USING btree ("company_id","invoice_id");--> statement-breakpoint
CREATE INDEX "invoices_company_kind_date_idx" ON "invoicing"."invoices" USING btree ("company_id","kind","date");--> statement-breakpoint
CREATE INDEX "invoices_company_partner_idx" ON "invoicing"."invoices" USING btree ("company_id","partner_id");--> statement-breakpoint
CREATE INDEX "invoices_company_entry_idx" ON "invoicing"."invoices" USING btree ("company_id","journal_entry_id");--> statement-breakpoint
CREATE INDEX "invoices_company_reversal_idx" ON "invoicing"."invoices" USING btree ("company_id","reversal_entry_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_company_invoice_idx" ON "invoicing"."payment_allocations" USING btree ("company_id","invoice_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_company_doc_idx" ON "invoicing"."payment_allocations" USING btree ("company_id","cash_document_id");