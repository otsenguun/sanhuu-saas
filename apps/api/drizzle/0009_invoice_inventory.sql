ALTER TABLE "invoicing"."invoice_lines" ADD COLUMN "item_id" uuid;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD COLUMN "warehouse_id" uuid;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD COLUMN "source_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "invoicing"."invoice_lines" ADD CONSTRAINT "invoice_lines_item_fk" FOREIGN KEY ("company_id","item_id") REFERENCES "inventory"."items"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoicing"."invoices" ADD CONSTRAINT "invoices_warehouse_fk" FOREIGN KEY ("company_id","warehouse_id") REFERENCES "inventory"."warehouses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inv_documents_source_invoice_uq" ON "inventory"."documents" USING btree ("company_id","source_invoice_id") WHERE source_invoice_id is not null;