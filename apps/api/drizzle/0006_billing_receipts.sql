CREATE TYPE "billing"."receipt_status" AS ENUM('pending', 'issued', 'failed', 'disabled');--> statement-breakpoint
CREATE TABLE "billing"."billing_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"status" "billing"."receipt_status" NOT NULL,
	"type" text,
	"customer_tin" text,
	"bill_id_suffix" text NOT NULL,
	"receipt_id" text,
	"lottery" text,
	"qr_data" text,
	"receipt_date" text,
	"issued_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_receipts_invoice_uq" UNIQUE("invoice_id"),
	CONSTRAINT "billing_receipts_issued_chk" CHECK ((status = 'issued') = (receipt_id is not null))
);
--> statement-breakpoint
ALTER TABLE "billing"."billing_receipts" ADD CONSTRAINT "billing_receipts_invoice_id_billing_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "billing"."billing_invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."billing_receipts" ADD CONSTRAINT "billing_receipts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_receipts_pending_idx" ON "billing"."billing_receipts" USING btree ("next_attempt_at") WHERE status = 'pending';