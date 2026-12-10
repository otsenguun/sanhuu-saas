ALTER TABLE "payroll"."run_lines" ADD COLUMN "vacation_days" numeric DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD COLUMN "average_daily_wage" numeric(18, 2) DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll"."run_lines" ADD COLUMN "vacation_pay" numeric(18, 2) DEFAULT '0';