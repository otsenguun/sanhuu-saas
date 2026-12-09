import { ForbiddenException, Global, Injectable, Module } from '@nestjs/common';
import { type BillingModuleCode, MODULE_NOT_IN_PLAN, moduleNotInPlanMessage } from '@sanhuu/shared';
import { eq } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { plans, subscriptions } from '../../db/schema';

/** Модулийн эрхийн алдаа (403) — guard болон domain service-ийн аль алинд ижил хэлбэртэй */
export const moduleNotInPlanError = (code: BillingModuleCode) =>
  new ForbiddenException({ statusCode: 403, message: moduleNotInPlanMessage(code), error: MODULE_NOT_IN_PLAN });

/**
 * Компанийн багцын модулийн эрх. Захиалгагүй компани → бүх модуль нээлттэй.
 * Туршилтын (trialing) компани өөрийн багцын (TRIAL_PLAN_CODE = business) модулиудтай.
 */
@Injectable()
export class EntitlementService {
  constructor(private readonly dbs: DbService) {}

  /** null = захиалгагүй (хязгааргүй) */
  async modulesOf(companyId: string): Promise<string[] | null> {
    const [row] = await this.dbs.db
      .select({ modules: plans.modules })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(eq(subscriptions.companyId, companyId))
      .limit(1);
    return row ? row.modules : null;
  }

  async hasModule(companyId: string, code: BillingModuleCode): Promise<boolean> {
    const mods = await this.modulesOf(companyId);
    return mods === null || mods.includes(code);
  }

  /** Модуль ороогүй бол 403 MODULE_NOT_IN_PLAN. Billing DB алдаа → fail-open (бүртгэлийг зогсоохгүй). */
  async assertModule(companyId: string, code: BillingModuleCode): Promise<void> {
    if (!(await this.hasModule(companyId, code))) throw moduleNotInPlanError(code);
  }
}

/** Глобал provider — InvoicingModule зэрэг BillingModule-ийг импортлолгүй ашиглана (@Optional) */
@Global()
@Module({ providers: [EntitlementService], exports: [EntitlementService] })
export class EntitlementModule {}
