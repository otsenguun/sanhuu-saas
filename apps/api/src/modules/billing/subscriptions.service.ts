import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  type BillingPeriod,
  type SubscriptionInfo,
  type SubscriptionStatus,
  TRIAL_DAYS,
  TRIAL_PLAN_CODE,
} from '@sanhuu/shared';
import { eq } from 'drizzle-orm';
import { COMPANY_CREATED, type CompanyCreatedEvent } from '../../common/events';
import { DbService, type Tx } from '../../db/db.service';
import { plans, subscriptions } from '../../db/schema';
import { BillingClock } from './billing-clock';
import { toPlanDto, toSubscriptionDto } from './billing.common';
import { canWrite, daysLeft, resolveState } from './domain/lifecycle';
import { addDays, extendPeriod } from './domain/period';
import { PlansService } from './plans.service';

export interface WriteAccess {
  allowed: boolean;
  /** Огноогоор тооцсон бодит төлөв; захиалгагүй бол null */
  status: SubscriptionStatus | null;
}

/** Компанийн захиалга: туршилт үүсгэх, мэдээлэл, бичих эрх, төлбөрөөр сунгах. */
@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly dbs: DbService,
    private readonly plans: PlansService,
    private readonly clock: BillingClock,
  ) {}

  /**
   * Компани үүсэхэд 30 хоногийн туршилт (Бизнес багц). Idempotent (компанид захиалга байвал юу ч хийхгүй).
   * Алдааг дээш шидэхгүй: компани аль хэдийн COMMIT болсон тул 500 буцаах нь хэрэглэгчид төөрөгдөл үүсгэнэ;
   * захиалгагүй компани хязгаарлалтгүй ажиллана (log-оор илрүүлж `createTrial`-ийг дахин дуудна).
   */
  @OnEvent(COMPANY_CREATED, { promisify: true })
  async handleCompanyCreated(event: CompanyCreatedEvent): Promise<void> {
    try {
      const created = await this.createTrial(event.companyId);
      if (created) this.logger.log(`Trial subscription created for company ${event.companyId}`);
    } catch (err) {
      this.logger.error(
        `Trial subscription failed for company ${event.companyId}`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /** true — шинээр үүсгэсэн, false — аль хэдийн захиалгатай */
  async createTrial(companyId: string): Promise<boolean> {
    const plan = await this.plans.findByCode(TRIAL_PLAN_CODE);
    if (!plan) throw new InternalServerErrorException(`Туршилтын багц (${TRIAL_PLAN_CODE}) олдсонгүй`);
    const now = this.clock.now();
    const trialEndsAt = addDays(now, TRIAL_DAYS);
    const inserted = await this.dbs.db
      .insert(subscriptions)
      .values({
        companyId,
        planId: plan.id,
        period: null,
        status: 'trialing',
        currentPeriodStart: now,
        currentPeriodEnd: trialEndsAt,
        trialEndsAt,
      })
      .onConflictDoNothing({ target: subscriptions.companyId })
      .returning({ id: subscriptions.id });
    return inserted.length > 0;
  }

  async getInfo(companyId: string): Promise<SubscriptionInfo> {
    const [row] = await this.dbs.db
      .select({ sub: subscriptions, plan: plans })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(eq(subscriptions.companyId, companyId))
      .limit(1);
    if (!row) return { subscription: null, canWrite: true, daysLeft: null, modules: null };
    const now = this.clock.now();
    const state = resolveState(row.sub, now);
    return {
      subscription: toSubscriptionDto(row.sub, row.plan, state),
      canWrite: canWrite(state.status),
      daysLeft: daysLeft(state, now),
      modules: toPlanDto(row.plan).modules,
    };
  }

  /** Write guard-д: нэг индекстэй query. Захиалгагүй компани → зөвшөөрнө. */
  async writeAccess(companyId: string): Promise<WriteAccess> {
    const [row] = await this.dbs.db
      .select({
        status: subscriptions.status,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        graceEndsAt: subscriptions.graceEndsAt,
      })
      .from(subscriptions)
      .where(eq(subscriptions.companyId, companyId))
      .limit(1);
    if (!row) return { allowed: true, status: null };
    const { status } = resolveState(row, this.clock.now());
    return { allowed: canWrite(status), status };
  }

  /**
   * Төлөгдсөн нэхэмжлэхээр захиалгыг идэвхжүүлнэ (нэхэмжлэхийн transaction дотор).
   * Хугацаа: max(одоо, currentPeriodEnd)-ээс 1 сар / 1 жил; багц, хугацааны төрөл солигдоно; grace арилна.
   */
  async applyPayment(
    tx: Tx,
    payment: { companyId: string; planId: string; period: BillingPeriod },
    now: Date,
  ): Promise<{ currentPeriodEnd: Date }> {
    const [current] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.companyId, payment.companyId))
      .for('update')
      .limit(1);

    const running =
      current && current.status !== 'read_only' && current.status !== 'cancelled' ? current.currentPeriodEnd : null;
    const { start, end } = extendPeriod(running, now, payment.period);
    // Тасралтгүй төлбөртэй (active, хугацаа дуусаагүй) бол эхлэх огноог хадгална, үгүй бол одооноос
    const keepStart = current?.status === 'active' && start.getTime() > now.getTime() && current.currentPeriodStart;
    const periodStart = keepStart ? current.currentPeriodStart! : now;

    if (!current) {
      await tx.insert(subscriptions).values({
        companyId: payment.companyId,
        planId: payment.planId,
        period: payment.period,
        status: 'active',
        currentPeriodStart: periodStart,
        currentPeriodEnd: end,
      });
    } else {
      await tx
        .update(subscriptions)
        .set({
          planId: payment.planId,
          period: payment.period,
          status: 'active',
          currentPeriodStart: periodStart,
          currentPeriodEnd: end,
          graceEndsAt: null,
          updatedAt: now,
        })
        .where(eq(subscriptions.id, current.id));
    }
    return { currentPeriodEnd: end };
  }
}
