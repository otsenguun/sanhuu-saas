CREATE SCHEMA "ebarimt";
--> statement-breakpoint
CREATE TYPE "ebarimt"."receipt_source_type" AS ENUM('sales_invoice');--> statement-breakpoint
CREATE TYPE "ebarimt"."receipt_status" AS ENUM('pending', 'issued', 'failed', 'returned');--> statement-breakpoint
CREATE TYPE "ebarimt"."receipt_type" AS ENUM('B2C_RECEIPT', 'B2B_RECEIPT');--> statement-breakpoint
CREATE TABLE "ebarimt"."ebarimt_settings" (
	"company_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"merchant_tin" text DEFAULT '' NOT NULL,
	"district_code" text DEFAULT '' NOT NULL,
	"branch_no" text DEFAULT '001' NOT NULL,
	"pos_no" text DEFAULT '001' NOT NULL,
	"pos_api_base_url" text DEFAULT 'http://localhost:7080' NOT NULL,
	"auto_issue" boolean DEFAULT false NOT NULL,
	"default_classification_code" text DEFAULT '0000000' NOT NULL,
	"default_measure_unit" text DEFAULT 'ш' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ebarimt_settings_pk" PRIMARY KEY("company_id")
);
--> statement-breakpoint
CREATE TABLE "ebarimt"."receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"source_type" "ebarimt"."receipt_source_type" NOT NULL,
	"source_id" uuid NOT NULL,
	"type" "ebarimt"."receipt_type" NOT NULL,
	"customer_tin" text,
	"consumer_no" text,
	"total_amount" numeric(19, 2) NOT NULL,
	"vat_amount" numeric(19, 2) NOT NULL,
	"city_tax_amount" numeric(19, 2) DEFAULT '0' NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "ebarimt"."receipt_status" DEFAULT 'pending' NOT NULL,
	"ddtd" text,
	"lottery" text,
	"qr_data" text,
	"pos_date" text,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"issued_at" timestamp with time zone,
	"returned_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipts_issued_chk" CHECK (status <> 'issued' or ddtd is not null)
);
--> statement-breakpoint
ALTER TABLE "ebarimt"."ebarimt_settings" ADD CONSTRAINT "ebarimt_settings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ebarimt"."receipts" ADD CONSTRAINT "receipts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ebarimt"."receipts" ADD CONSTRAINT "receipts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ebarimt"."receipts" ADD CONSTRAINT "receipts_invoice_fk" FOREIGN KEY ("company_id","source_id") REFERENCES "invoicing"."invoices"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "receipts_active_source_uq" ON "ebarimt"."receipts" USING btree ("company_id","source_type","source_id") WHERE status <> 'returned';--> statement-breakpoint
CREATE INDEX "receipts_company_status_idx" ON "ebarimt"."receipts" USING btree ("company_id","status","created_at");--> statement-breakpoint
CREATE INDEX "receipts_company_ddtd_idx" ON "ebarimt"."receipts" USING btree ("company_id","ddtd");