CREATE SCHEMA "inventory";
--> statement-breakpoint
CREATE TYPE "inventory"."costing_method" AS ENUM('weighted_average', 'fifo');--> statement-breakpoint
CREATE TYPE "inventory"."document_status" AS ENUM('draft', 'posted', 'cancelled');--> statement-breakpoint
CREATE TYPE "inventory"."document_type" AS ENUM('receipt', 'issue', 'transfer', 'adjustment');--> statement-breakpoint
CREATE TYPE "inventory"."item_type" AS ENUM('goods', 'material', 'finished');--> statement-breakpoint
ALTER TYPE "ledger"."entry_source" ADD VALUE 'inventory';--> statement-breakpoint
CREATE TABLE "inventory"."cost_layers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"movement_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"original_quantity" numeric(19, 4) NOT NULL,
	"remaining_quantity" numeric(19, 4) NOT NULL,
	"unit_cost" numeric(21, 6) NOT NULL,
	CONSTRAINT "inv_cost_layers_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "inv_cost_layers_qty_chk" CHECK (remaining_quantity >= 0 and remaining_quantity <= original_quantity)
);
--> statement-breakpoint
CREATE TABLE "inventory"."document_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" numeric(19, 4) NOT NULL,
	"counted_quantity" numeric(19, 4),
	"system_quantity" numeric(19, 4),
	"unit_cost" numeric(21, 6),
	"amount" numeric(19, 2),
	"description" text,
	CONSTRAINT "inv_document_lines_doc_line_uq" UNIQUE("document_id","line_no"),
	CONSTRAINT "inv_document_lines_company_id_uq" UNIQUE("company_id","id")
);
--> statement-breakpoint
CREATE TABLE "inventory"."document_sequences" (
	"company_id" uuid NOT NULL,
	"type" "inventory"."document_type" NOT NULL,
	"year" integer NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "document_sequences_company_id_type_year_pk" PRIMARY KEY("company_id","type","year")
);
--> statement-breakpoint
CREATE TABLE "inventory"."documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"type" "inventory"."document_type" NOT NULL,
	"number" text,
	"date" date NOT NULL,
	"status" "inventory"."document_status" DEFAULT 'draft' NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"to_warehouse_id" uuid,
	"partner_id" uuid,
	"counter_account_id" uuid,
	"description" text DEFAULT '' NOT NULL,
	"journal_entry_id" uuid,
	"reversal_entry_id" uuid,
	"created_by" uuid NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_documents_company_number_uq" UNIQUE("company_id","number"),
	CONSTRAINT "inv_documents_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "inv_documents_number_chk" CHECK ((status = 'draft') = (number is null))
);
--> statement-breakpoint
CREATE TABLE "inventory"."settings" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"costing_method" "inventory"."costing_method" DEFAULT 'weighted_average' NOT NULL,
	"inventory_account_id" uuid,
	"cogs_account_id" uuid,
	"shortage_account_id" uuid,
	"surplus_account_id" uuid,
	"default_warehouse_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory"."items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"type" "inventory"."item_type" DEFAULT 'goods' NOT NULL,
	"unit" text NOT NULL,
	"barcode" text,
	"inventory_account_id" uuid,
	"sales_price" numeric(19, 2),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_company_code_uq" UNIQUE("company_id","code"),
	CONSTRAINT "items_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "items_sales_price_chk" CHECK (sales_price is null or sales_price >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory"."layer_consumptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"movement_id" uuid NOT NULL,
	"layer_id" uuid NOT NULL,
	"quantity" numeric(19, 4) NOT NULL,
	"amount" numeric(19, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory"."stock_balances" (
	"company_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"quantity" numeric(19, 4) DEFAULT '0' NOT NULL,
	"amount" numeric(19, 2) DEFAULT '0' NOT NULL,
	"last_date" date,
	"last_movement_seq" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_balances_company_id_item_id_warehouse_id_pk" PRIMARY KEY("company_id","item_id","warehouse_id"),
	CONSTRAINT "stock_balances_nonneg_chk" CHECK (quantity >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory"."movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigserial NOT NULL,
	"company_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"document_line_id" uuid NOT NULL,
	"date" date NOT NULL,
	"quantity" numeric(19, 4) NOT NULL,
	"unit_cost" numeric(21, 6) NOT NULL,
	"amount" numeric(19, 2) NOT NULL,
	"balance_quantity" numeric(19, 4) NOT NULL,
	"balance_amount" numeric(19, 2) NOT NULL,
	"reverses_movement_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_movements_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "inv_movements_balance_chk" CHECK (balance_quantity >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory"."warehouses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "warehouses_company_code_uq" UNIQUE("company_id","code"),
	CONSTRAINT "warehouses_company_id_uq" UNIQUE("company_id","id")
);
--> statement-breakpoint
ALTER TABLE "inventory"."cost_layers" ADD CONSTRAINT "cost_layers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."cost_layers" ADD CONSTRAINT "inv_cost_layers_movement_fk" FOREIGN KEY ("company_id","movement_id") REFERENCES "inventory"."movements"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."document_lines" ADD CONSTRAINT "document_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."document_lines" ADD CONSTRAINT "inv_document_lines_document_fk" FOREIGN KEY ("company_id","document_id") REFERENCES "inventory"."documents"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."document_lines" ADD CONSTRAINT "inv_document_lines_item_fk" FOREIGN KEY ("company_id","item_id") REFERENCES "inventory"."items"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."document_sequences" ADD CONSTRAINT "document_sequences_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "documents_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "documents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "documents_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "documents_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "inv_documents_warehouse_fk" FOREIGN KEY ("company_id","warehouse_id") REFERENCES "inventory"."warehouses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "inv_documents_to_warehouse_fk" FOREIGN KEY ("company_id","to_warehouse_id") REFERENCES "inventory"."warehouses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "inv_documents_partner_fk" FOREIGN KEY ("company_id","partner_id") REFERENCES "partners"."partners"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "inv_documents_counter_account_fk" FOREIGN KEY ("company_id","counter_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "inv_documents_journal_entry_fk" FOREIGN KEY ("company_id","journal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."documents" ADD CONSTRAINT "inv_documents_reversal_entry_fk" FOREIGN KEY ("company_id","reversal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."settings" ADD CONSTRAINT "settings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."settings" ADD CONSTRAINT "inv_settings_inventory_account_fk" FOREIGN KEY ("company_id","inventory_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."settings" ADD CONSTRAINT "inv_settings_cogs_account_fk" FOREIGN KEY ("company_id","cogs_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."settings" ADD CONSTRAINT "inv_settings_shortage_account_fk" FOREIGN KEY ("company_id","shortage_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."settings" ADD CONSTRAINT "inv_settings_surplus_account_fk" FOREIGN KEY ("company_id","surplus_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."settings" ADD CONSTRAINT "inv_settings_default_warehouse_fk" FOREIGN KEY ("company_id","default_warehouse_id") REFERENCES "inventory"."warehouses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_inventory_account_fk" FOREIGN KEY ("company_id","inventory_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."layer_consumptions" ADD CONSTRAINT "layer_consumptions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."layer_consumptions" ADD CONSTRAINT "inv_layer_consumptions_movement_fk" FOREIGN KEY ("company_id","movement_id") REFERENCES "inventory"."movements"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."layer_consumptions" ADD CONSTRAINT "inv_layer_consumptions_layer_fk" FOREIGN KEY ("company_id","layer_id") REFERENCES "inventory"."cost_layers"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_balances" ADD CONSTRAINT "stock_balances_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_balances" ADD CONSTRAINT "stock_balances_item_fk" FOREIGN KEY ("company_id","item_id") REFERENCES "inventory"."items"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_balances" ADD CONSTRAINT "stock_balances_warehouse_fk" FOREIGN KEY ("company_id","warehouse_id") REFERENCES "inventory"."warehouses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movements" ADD CONSTRAINT "movements_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movements" ADD CONSTRAINT "inv_movements_item_fk" FOREIGN KEY ("company_id","item_id") REFERENCES "inventory"."items"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movements" ADD CONSTRAINT "inv_movements_warehouse_fk" FOREIGN KEY ("company_id","warehouse_id") REFERENCES "inventory"."warehouses"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movements" ADD CONSTRAINT "inv_movements_document_fk" FOREIGN KEY ("company_id","document_id") REFERENCES "inventory"."documents"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movements" ADD CONSTRAINT "inv_movements_line_fk" FOREIGN KEY ("company_id","document_line_id") REFERENCES "inventory"."document_lines"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."warehouses" ADD CONSTRAINT "warehouses_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inv_cost_layers_open_idx" ON "inventory"."cost_layers" USING btree ("company_id","item_id","warehouse_id","seq") WHERE remaining_quantity > 0;--> statement-breakpoint
CREATE INDEX "inv_documents_company_date_idx" ON "inventory"."documents" USING btree ("company_id","date");--> statement-breakpoint
CREATE INDEX "inv_layer_consumptions_movement_idx" ON "inventory"."layer_consumptions" USING btree ("company_id","movement_id");--> statement-breakpoint
CREATE INDEX "inv_movements_item_wh_seq_idx" ON "inventory"."movements" USING btree ("company_id","item_id","warehouse_id","seq");--> statement-breakpoint
CREATE INDEX "inv_movements_company_date_idx" ON "inventory"."movements" USING btree ("company_id","date");--> statement-breakpoint
CREATE INDEX "inv_movements_document_idx" ON "inventory"."movements" USING btree ("company_id","document_id");