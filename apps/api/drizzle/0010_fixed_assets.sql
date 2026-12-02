CREATE SCHEMA "fixed_assets";
--> statement-breakpoint
CREATE TYPE "fixed_assets"."asset_status" AS ENUM('draft', 'active', 'disposed');--> statement-breakpoint
CREATE TYPE "fixed_assets"."depreciation_method" AS ENUM('straight_line', 'declining_balance');--> statement-breakpoint
CREATE TYPE "fixed_assets"."disposal_type" AS ENUM('sale', 'write_off');--> statement-breakpoint
CREATE TYPE "fixed_assets"."run_status" AS ENUM('posted', 'cancelled');--> statement-breakpoint
ALTER TYPE "ledger"."entry_source" ADD VALUE 'fixed_assets';--> statement-breakpoint
CREATE TABLE "fixed_assets"."categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"is_intangible" boolean DEFAULT false NOT NULL,
	"asset_account_id" uuid NOT NULL,
	"accumulated_account_id" uuid NOT NULL,
	"expense_account_id" uuid NOT NULL,
	"default_method" "fixed_assets"."depreciation_method" DEFAULT 'straight_line' NOT NULL,
	"default_useful_life_months" integer NOT NULL,
	"tax_useful_life_months" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fa_categories_company_code_uq" UNIQUE("company_id","code"),
	CONSTRAINT "fa_categories_company_id_uq" UNIQUE("company_id","id")
);
--> statement-breakpoint
CREATE TABLE "fixed_assets"."assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category_id" uuid NOT NULL,
	"status" "fixed_assets"."asset_status" DEFAULT 'draft' NOT NULL,
	"acquisition_date" date NOT NULL,
	"in_service_date" date NOT NULL,
	"cost" numeric(19, 2) NOT NULL,
	"salvage_value" numeric(19, 2) DEFAULT '0' NOT NULL,
	"method" "fixed_assets"."depreciation_method" NOT NULL,
	"declining_factor" numeric(5, 2) DEFAULT '2' NOT NULL,
	"useful_life_months" integer NOT NULL,
	"tax_useful_life_months" integer NOT NULL,
	"opening_accumulated_depreciation" numeric(19, 2) DEFAULT '0' NOT NULL,
	"opening_tax_accumulated_depreciation" numeric(19, 2) DEFAULT '0' NOT NULL,
	"opening_period" text,
	"location" text,
	"responsible_person" text,
	"description" text,
	"acquisition_entry_id" uuid,
	"acquisition_reversal_entry_id" uuid,
	"activated_at" timestamp with time zone,
	"activated_by" uuid,
	"disposal_date" date,
	"disposal_type" "fixed_assets"."disposal_type",
	"disposal_proceeds" numeric(19, 2),
	"disposal_proceeds_account_id" uuid,
	"disposal_partner_id" uuid,
	"disposal_gain_loss" numeric(19, 2),
	"disposal_reason" text,
	"disposal_entry_id" uuid,
	"disposed_by" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fa_assets_company_code_uq" UNIQUE("company_id","code"),
	CONSTRAINT "fa_assets_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "fa_assets_cost_chk" CHECK (cost > 0 and salvage_value >= 0 and salvage_value < cost),
	CONSTRAINT "fa_assets_life_chk" CHECK (useful_life_months > 0 and tax_useful_life_months > 0),
	CONSTRAINT "fa_assets_dates_chk" CHECK (in_service_date >= acquisition_date),
	CONSTRAINT "fa_assets_disposed_chk" CHECK ((status = 'disposed') = (disposal_date is not null))
);
--> statement-breakpoint
CREATE TABLE "fixed_assets"."depreciation_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"amount" numeric(19, 2) NOT NULL,
	"tax_amount" numeric(19, 2) NOT NULL,
	"accumulated_after" numeric(19, 2) NOT NULL,
	"tax_accumulated_after" numeric(19, 2) NOT NULL,
	CONSTRAINT "fa_lines_run_asset_uq" UNIQUE("run_id","asset_id"),
	CONSTRAINT "fa_lines_amount_chk" CHECK (amount >= 0 and tax_amount >= 0)
);
--> statement-breakpoint
CREATE TABLE "fixed_assets"."depreciation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"status" "fixed_assets"."run_status" DEFAULT 'posted' NOT NULL,
	"total_amount" numeric(19, 2) NOT NULL,
	"total_tax_amount" numeric(19, 2) NOT NULL,
	"journal_entry_id" uuid,
	"reversal_entry_id" uuid,
	"posted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_by" uuid NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	CONSTRAINT "fa_runs_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "fa_runs_month_chk" CHECK (month between 1 and 12)
);
--> statement-breakpoint
CREATE TABLE "fixed_assets"."settings" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"gain_account_id" uuid,
	"loss_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fixed_assets"."categories" ADD CONSTRAINT "categories_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."categories" ADD CONSTRAINT "fa_categories_asset_account_fk" FOREIGN KEY ("company_id","asset_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."categories" ADD CONSTRAINT "fa_categories_accumulated_account_fk" FOREIGN KEY ("company_id","accumulated_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."categories" ADD CONSTRAINT "fa_categories_expense_account_fk" FOREIGN KEY ("company_id","expense_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "assets_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "assets_activated_by_users_id_fk" FOREIGN KEY ("activated_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "assets_disposed_by_users_id_fk" FOREIGN KEY ("disposed_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "assets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "fa_assets_category_fk" FOREIGN KEY ("company_id","category_id") REFERENCES "fixed_assets"."categories"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "fa_assets_proceeds_account_fk" FOREIGN KEY ("company_id","disposal_proceeds_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "fa_assets_disposal_partner_fk" FOREIGN KEY ("company_id","disposal_partner_id") REFERENCES "partners"."partners"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "fa_assets_acquisition_entry_fk" FOREIGN KEY ("company_id","acquisition_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "fa_assets_acquisition_reversal_fk" FOREIGN KEY ("company_id","acquisition_reversal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."assets" ADD CONSTRAINT "fa_assets_disposal_entry_fk" FOREIGN KEY ("company_id","disposal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_lines" ADD CONSTRAINT "depreciation_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_lines" ADD CONSTRAINT "fa_lines_run_fk" FOREIGN KEY ("company_id","run_id") REFERENCES "fixed_assets"."depreciation_runs"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_lines" ADD CONSTRAINT "fa_lines_asset_fk" FOREIGN KEY ("company_id","asset_id") REFERENCES "fixed_assets"."assets"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_runs" ADD CONSTRAINT "depreciation_runs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_runs" ADD CONSTRAINT "depreciation_runs_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_runs" ADD CONSTRAINT "depreciation_runs_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "platform"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_runs" ADD CONSTRAINT "fa_runs_entry_fk" FOREIGN KEY ("company_id","journal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."depreciation_runs" ADD CONSTRAINT "fa_runs_reversal_fk" FOREIGN KEY ("company_id","reversal_entry_id") REFERENCES "ledger"."journal_entries"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."settings" ADD CONSTRAINT "settings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."settings" ADD CONSTRAINT "fa_settings_gain_fk" FOREIGN KEY ("company_id","gain_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets"."settings" ADD CONSTRAINT "fa_settings_loss_fk" FOREIGN KEY ("company_id","loss_account_id") REFERENCES "ledger"."accounts"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fa_assets_company_status_idx" ON "fixed_assets"."assets" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "fa_lines_company_asset_idx" ON "fixed_assets"."depreciation_lines" USING btree ("company_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fa_runs_posted_month_uq" ON "fixed_assets"."depreciation_runs" USING btree ("company_id","year","month") WHERE status = 'posted';