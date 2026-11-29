CREATE SCHEMA "billing";
--> statement-breakpoint
CREATE TYPE "billing"."invoice_status" AS ENUM('pending', 'paid', 'cancelled', 'expired');--> statement-breakpoint
CREATE TYPE "billing"."billing_period" AS ENUM('monthly', 'yearly');--> statement-breakpoint
CREATE TYPE "billing"."subscription_status" AS ENUM('trialing', 'active', 'past_due', 'grace', 'read_only', 'cancelled');--> statement-breakpoint
ALTER TYPE "ledger"."entry_source" ADD VALUE 'opening';--> statement-breakpoint
CREATE TABLE "billing"."invoice_sequences" (
	"year" integer PRIMARY KEY NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing"."billing_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"company_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"period" "billing"."billing_period" NOT NULL,
	"amount" numeric(19, 2) NOT NULL,
	"status" "billing"."invoice_status" DEFAULT 'pending' NOT NULL,
	"qpay_invoice_id" text,
	"qr_text" text,
	"qr_image" text,
	"payment_url" text,
	"deeplinks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by_user_id" uuid,
	"expires_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_invoices_number_uq" UNIQUE("number"),
	CONSTRAINT "billing_invoices_qpay_invoice_uq" UNIQUE("qpay_invoice_id"),
	CONSTRAINT "billing_invoices_amount_chk" CHECK (amount > 0),
	CONSTRAINT "billing_invoices_paid_chk" CHECK ((status = 'paid') = (paid_at is not null))
);
--> statement-breakpoint
CREATE TABLE "billing"."payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_payment_id" text NOT NULL,
	"amount" numeric(19, 2) NOT NULL,
	"currency" text DEFAULT 'MNT' NOT NULL,
	"paid_at" timestamp with time zone,
	"raw_payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_provider_payment_uq" UNIQUE("provider","provider_payment_id")
);
--> statement-breakpoint
CREATE TABLE "billing"."plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"monthly_price" numeric(19, 2) NOT NULL,
	"yearly_price" numeric(19, 2) NOT NULL,
	"max_users" integer,
	"max_companies" integer,
	"modules" text[] DEFAULT '{}'::text[] NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_code_uq" UNIQUE("code"),
	CONSTRAINT "plans_prices_chk" CHECK (monthly_price >= 0 and yearly_price >= 0)
);
--> statement-breakpoint
CREATE TABLE "billing"."subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"period" "billing"."billing_period",
	"status" "billing"."subscription_status" NOT NULL,
	"current_period_start" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"trial_ends_at" timestamp with time zone,
	"grace_ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_company_uq" UNIQUE("company_id")
);
--> statement-breakpoint
ALTER TABLE "ledger"."accounts" ADD COLUMN "statement_line" text;--> statement-breakpoint
ALTER TABLE "billing"."billing_invoices" ADD CONSTRAINT "billing_invoices_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."billing_invoices" ADD CONSTRAINT "billing_invoices_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "billing"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."billing_invoices" ADD CONSTRAINT "billing_invoices_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_invoice_id_billing_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "billing"."billing_invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."subscriptions" ADD CONSTRAINT "subscriptions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."subscriptions" ADD CONSTRAINT "subscriptions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "billing"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_invoices_company_created_idx" ON "billing"."billing_invoices" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "billing_invoices_status_expires_idx" ON "billing"."billing_invoices" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "payments_invoice_idx" ON "billing"."payments" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "subscriptions_status_end_idx" ON "billing"."subscriptions" USING btree ("status","current_period_end");