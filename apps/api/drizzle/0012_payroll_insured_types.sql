CREATE TYPE "payroll"."org_unit_kind" AS ENUM('branch', 'department');--> statement-breakpoint
CREATE TYPE "payroll"."residency" AS ENUM('resident', 'non_resident');--> statement-breakpoint
CREATE TABLE "payroll"."insured_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"effective_from" date NOT NULL,
	"name" text NOT NULL,
	"base" text NOT NULL,
	"pension_employer" numeric(7, 4) NOT NULL,
	"pension_employee" numeric(7, 4) NOT NULL,
	"benefit_employer" numeric(7, 4) NOT NULL,
	"benefit_employee" numeric(7, 4) NOT NULL,
	"unemployment_employer" numeric(7, 4) NOT NULL,
	"unemployment_employee" numeric(7, 4) NOT NULL,
	"health_employer" numeric(7, 4) NOT NULL,
	"health_employee" numeric(7, 4) NOT NULL,
	"accident" boolean NOT NULL,
	"source" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_insured_types_code_from_uq" UNIQUE("code","effective_from"),
	CONSTRAINT "payroll_insured_types_base_chk" CHECK (base in ('wage', 'minimum_wage'))
);
--> statement-breakpoint
CREATE TABLE "payroll"."org_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" "payroll"."org_unit_kind" NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_org_units_company_kind_name_uq" UNIQUE("company_id","kind","name"),
	CONSTRAINT "payroll_org_units_company_id_uq" UNIQUE("company_id","id")
);
--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD COLUMN "branch_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD COLUMN "department_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD COLUMN "insured_type_code" text DEFAULT '01001' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD COLUMN "accident_rate" numeric(7, 4);--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD COLUMN "residency" "payroll"."residency" DEFAULT 'resident' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD COLUMN "taxpayer_number" text;--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD COLUMN "insured_type_code" text DEFAULT '01001' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD COLUMN "accident_rate" numeric(7, 4) DEFAULT '0.5' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD COLUMN "ndsh_breakdown" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."runs" ADD COLUMN "insured_types" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."settings" ADD COLUMN "accident_rate" numeric(7, 4) DEFAULT '0.5' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."org_units" ADD CONSTRAINT "org_units_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD CONSTRAINT "payroll_employees_branch_fk" FOREIGN KEY ("company_id","branch_id") REFERENCES "payroll"."org_units"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll"."employees" ADD CONSTRAINT "payroll_employees_department_fk" FOREIGN KEY ("company_id","department_id") REFERENCES "payroll"."org_units"("company_id","id") ON DELETE no action ON UPDATE no action;