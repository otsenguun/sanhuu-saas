ALTER TYPE "ledger"."entry_source" ADD VALUE 'fx_revaluation';--> statement-breakpoint
ALTER TYPE "ledger"."entry_source" ADD VALUE 'closing';--> statement-breakpoint
CREATE TABLE "ledger"."exchange_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"date" date NOT NULL,
	"rate" numeric(19, 6) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exchange_rates_company_currency_date_uq" UNIQUE("company_id","currency","date"),
	CONSTRAINT "exchange_rates_rate_chk" CHECK (rate > 0),
	CONSTRAINT "exchange_rates_currency_chk" CHECK (currency ~ '^[A-Z]{3}$' and currency <> 'MNT')
);
--> statement-breakpoint
ALTER TABLE "ledger"."accounts" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "ledger"."journal_lines" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "ledger"."journal_lines" ADD COLUMN "amount_currency" numeric(19, 2);--> statement-breakpoint
ALTER TABLE "treasury"."cash_documents" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "treasury"."cash_documents" ADD COLUMN "amount_currency" numeric(19, 2);--> statement-breakpoint
ALTER TABLE "treasury"."cash_documents" ADD COLUMN "rate" numeric(19, 6);--> statement-breakpoint
ALTER TABLE "ledger"."exchange_rates" ADD CONSTRAINT "exchange_rates_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."exchange_rates" ADD CONSTRAINT "exchange_rates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger"."accounts" ADD CONSTRAINT "accounts_currency_chk" CHECK (currency is null or (currency ~ '^[A-Z]{3}$' and currency <> 'MNT'));--> statement-breakpoint
ALTER TABLE "ledger"."journal_lines" ADD CONSTRAINT "journal_lines_currency_chk" CHECK ((currency is null) = (amount_currency is null) and (amount_currency is null or amount_currency >= 0));--> statement-breakpoint
ALTER TABLE "treasury"."cash_documents" ADD CONSTRAINT "cash_documents_currency_chk" CHECK ((currency is null) = (amount_currency is null) and (currency is null) = (rate is null) and (rate is null or (rate > 0 and amount_currency > 0)));