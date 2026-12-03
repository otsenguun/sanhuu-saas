CREATE SCHEMA "arap";
--> statement-breakpoint
CREATE TYPE "ledger"."partner_ledger" AS ENUM('receivable', 'payable');--> statement-breakpoint
CREATE TYPE "arap"."settlement_kind" AS ENUM('manual', 'auto', 'allocation', 'reversal');--> statement-breakpoint
CREATE TABLE "arap"."settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"partner_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"debit_line_id" uuid NOT NULL,
	"credit_line_id" uuid NOT NULL,
	"amount" numeric(19, 2) NOT NULL,
	"date" date NOT NULL,
	"kind" "arap"."settlement_kind" DEFAULT 'manual' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "arap_settlements_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "arap_settlements_amount_chk" CHECK (amount > 0),
	CONSTRAINT "arap_settlements_lines_chk" CHECK (debit_line_id <> credit_line_id)
);
--> statement-breakpoint
ALTER TABLE "ledger"."accounts" ADD COLUMN "partner_ledger" "ledger"."partner_ledger";--> statement-breakpoint
ALTER TABLE "ledger"."journal_lines" ADD CONSTRAINT "journal_lines_company_id_uq" UNIQUE("company_id","id");--> statement-breakpoint
ALTER TABLE "arap"."settlements" ADD CONSTRAINT "settlements_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arap"."settlements" ADD CONSTRAINT "settlements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arap"."settlements" ADD CONSTRAINT "arap_settlements_debit_line_fk" FOREIGN KEY ("company_id","debit_line_id") REFERENCES "ledger"."journal_lines"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arap"."settlements" ADD CONSTRAINT "arap_settlements_credit_line_fk" FOREIGN KEY ("company_id","credit_line_id") REFERENCES "ledger"."journal_lines"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arap"."settlements" ADD CONSTRAINT "arap_settlements_partner_fk" FOREIGN KEY ("company_id","partner_id") REFERENCES "partners"."partners"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arap"."settlements" ADD CONSTRAINT "arap_settlements_account_fk" FOREIGN KEY ("company_id","account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "arap_settlements_debit_idx" ON "arap"."settlements" USING btree ("company_id","debit_line_id");--> statement-breakpoint
CREATE INDEX "arap_settlements_credit_idx" ON "arap"."settlements" USING btree ("company_id","credit_line_id");--> statement-breakpoint
CREATE INDEX "arap_settlements_partner_idx" ON "arap"."settlements" USING btree ("company_id","partner_id");--> statement-breakpoint--> statement-breakpoint
-- Өгөгдөл шилжүүлэлт (гараар нэмсэн): тооцооны дансны тэмдэг — стандарт кодууд + нэхэмжлэхийн тохиргооны авлага/өглөгийн данс
UPDATE "ledger"."accounts" SET "partner_ledger" = 'receivable' WHERE "code" IN ('1201', '3503') AND NOT "is_group";--> statement-breakpoint
UPDATE "ledger"."accounts" SET "partner_ledger" = 'payable' WHERE "code" IN ('3101', '1603') AND NOT "is_group";--> statement-breakpoint
UPDATE "ledger"."accounts" a SET "partner_ledger" = 'receivable' FROM "invoicing"."invoicing_settings" s WHERE s."company_id" = a."company_id" AND a."id" = s."ar_account_id" AND a."partner_ledger" IS NULL AND NOT a."is_group";--> statement-breakpoint
UPDATE "ledger"."accounts" a SET "partner_ledger" = 'payable' FROM "invoicing"."invoicing_settings" s WHERE s."company_id" = a."company_id" AND a."id" = s."ap_account_id" AND a."partner_ledger" IS NULL AND NOT a."is_group";--> statement-breakpoint
-- Нэхэмжлэх ↔ мөнгөн баримтын тулгалт → settlements (kind='allocation'); sales: Дт = нэхэмжлэхийн мөр, purchase: Кт = нэхэмжлэхийн мөр
INSERT INTO "arap"."settlements" ("company_id", "partner_id", "account_id", "debit_line_id", "credit_line_id", "amount", "date", "kind", "created_by", "created_at")
SELECT pa."company_id", i."partner_id", i."party_account_id",
  CASE WHEN i."kind" = 'sales' THEN il."id" ELSE cl."id" END,
  CASE WHEN i."kind" = 'sales' THEN cl."id" ELSE il."id" END,
  pa."amount", GREATEST(i."date", cd."date"), 'allocation', pa."created_by", pa."created_at"
FROM "invoicing"."payment_allocations" pa
JOIN "invoicing"."invoices" i ON i."id" = pa."invoice_id" AND i."company_id" = pa."company_id"
JOIN "treasury"."cash_documents" cd ON cd."id" = pa."cash_document_id" AND cd."company_id" = pa."company_id"
JOIN LATERAL (SELECT jl."id" FROM "ledger"."journal_lines" jl WHERE jl."company_id" = i."company_id" AND jl."entry_id" = i."journal_entry_id" AND jl."account_id" = i."party_account_id" AND jl."partner_id" = i."partner_id" ORDER BY jl."line_no" LIMIT 1) il ON true
JOIN LATERAL (SELECT jl."id" FROM "ledger"."journal_lines" jl WHERE jl."company_id" = cd."company_id" AND jl."entry_id" = cd."journal_entry_id" AND jl."account_id" = i."party_account_id" AND jl."partner_id" = cd."partner_id" ORDER BY jl."line_no" LIMIT 1) cl ON true
WHERE i."status" = 'posted' AND cd."status" = 'posted';--> statement-breakpoint
-- Сторнодсон бичилт: тооцооны дансны эх мөр ↔ сторно мөр (kind='reversal')
INSERT INTO "arap"."settlements" ("company_id", "partner_id", "account_id", "debit_line_id", "credit_line_id", "amount", "date", "kind", "created_by", "created_at")
SELECT o."company_id", o."partner_id", o."account_id",
  CASE WHEN o."debit" > 0 THEN o."id" ELSE r."id" END,
  CASE WHEN o."debit" > 0 THEN r."id" ELSE o."id" END,
  GREATEST(o."debit", o."credit"), re."date", 'reversal', NULL, now()
FROM "ledger"."journal_entries" oe
JOIN "ledger"."journal_entries" re ON re."id" = oe."reversed_by_id" AND re."company_id" = oe."company_id"
JOIN "ledger"."journal_lines" o ON o."entry_id" = oe."id" AND o."company_id" = oe."company_id"
JOIN "ledger"."accounts" a ON a."id" = o."account_id" AND a."company_id" = o."company_id" AND a."partner_ledger" IS NOT NULL
JOIN "ledger"."journal_lines" r ON r."entry_id" = re."id" AND r."line_no" = o."line_no" AND r."account_id" = o."account_id" AND r."partner_id" = o."partner_id"
WHERE o."partner_id" IS NOT NULL AND GREATEST(o."debit", o."credit") > 0;
