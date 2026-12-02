import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { and, eq, inArray, isNull, lte, or } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { billingInvoices, subscriptions } from '../../db/schema';
import { BillingClock } from './billing-clock';
import { BillingReceiptsService } from './billing-receipts.service';
import { lifecycleIntervalMs } from './billing.config';
import { lifecycleTransition, RUNNING_STATUSES } from './domain/lifecycle';

export interface LifecycleResult {
  toGrace: number;
  toReadOnly: number;
  invoicesExpired: number;
  /** Дахин оролдсон e-barimt баримтын тоо */
  receiptsProcessed: number;
}

/** Анхны ажиллагааг апп эхэлснээс хойш хойшлуулах (startup-ийг ачаалахгүй) */
const FIRST_RUN_DELAY_MS = 15_000;

/**
 * Захиалгын хугацааны job: trialing/active/past_due (хугацаа дууссан) → grace (7 хоног) → read_only;
 * хугацаа нь дууссан pending нэхэмжлэх → expired. Өгөгдөл ХЭЗЭЭ Ч устгахгүй.
 * Энгийн setInterval scheduler (BILLING_LIFECYCLE_INTERVAL_MS, анхдагч 1 цаг; NODE_ENV=test үед идэвхгүй).
 * Олон instance зэрэг ажиллавал аюулгүй: мөр бүрийг түгжиж, шинэ утгаар нь дахин тооцно.
 */
@Injectable()
export class BillingLifecycleService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BillingLifecycleService.name);
  private interval: NodeJS.Timeout | null = null;
  private firstRun: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly dbs: DbService,
    private readonly clock: BillingClock,
    private readonly receipts: BillingReceiptsService,
  ) {}

  onApplicationBootstrap(): void {
    const every = lifecycleIntervalMs();
    if (!every) return;
    this.firstRun = setTimeout(() => void this.tick(), Math.min(FIRST_RUN_DELAY_MS, every));
    this.interval = setInterval(() => void this.tick(), every);
    this.firstRun.unref();
    this.interval.unref();
    this.logger.log(`Billing lifecycle job scheduled every ${Math.round(every / 1000)}s`);
  }

  onModuleDestroy(): void {
    if (this.firstRun) clearTimeout(this.firstRun);
    if (this.interval) clearInterval(this.interval);
    this.firstRun = this.interval = null;
  }

  async run(now: Date = this.clock.now()): Promise<LifecycleResult> {
    const result: LifecycleResult = { toGrace: 0, toReadOnly: 0, invoicesExpired: 0, receiptsProcessed: 0 };

    const candidates = await this.dbs.db
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .where(
        or(
          and(inArray(subscriptions.status, [...RUNNING_STATUSES]), lte(subscriptions.currentPeriodEnd, now)),
          and(
            eq(subscriptions.status, 'grace'),
            or(isNull(subscriptions.graceEndsAt), lte(subscriptions.graceEndsAt, now)),
          ),
        ),
      );

    for (const { id } of candidates) {
      // Төлбөр (applyPayment) мөн энэ мөрийг түгждэг — зэрэг орсон төлбөрийг дарж бичихгүй
      const moved = await this.dbs.db.transaction(async (tx) => {
        const [row] = await tx.select().from(subscriptions).where(eq(subscriptions.id, id)).for('update');
        const next = row && lifecycleTransition(row, now);
        if (!next) return null;
        await tx
          .update(subscriptions)
          .set({ status: next.status, graceEndsAt: next.graceEndsAt, updatedAt: now })
          .where(eq(subscriptions.id, id));
        return next.status;
      });
      if (moved === 'grace') result.toGrace++;
      else if (moved === 'read_only') result.toReadOnly++;
    }

    const expired = await this.dbs.db
      .update(billingInvoices)
      .set({ status: 'expired', updatedAt: now })
      .where(and(eq(billingInvoices.status, 'pending'), lte(billingInvoices.expiresAt, now)))
      .returning({ id: billingInvoices.id });
    result.invoicesExpired = expired.length;
    result.receiptsProcessed = await this.receipts.processDue();
    return result;
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const r = await this.run();
      if (r.toGrace || r.toReadOnly || r.invoicesExpired || r.receiptsProcessed) {
        this.logger.log(
          `Lifecycle: ${r.toGrace} → grace, ${r.toReadOnly} → read_only, ${r.invoicesExpired} invoice(s) expired, ${r.receiptsProcessed} receipt(s) retried`,
        );
      }
    } catch (err) {
      this.logger.error('Billing lifecycle job failed', err instanceof Error ? err.stack : String(err));
    } finally {
      this.running = false;
    }
  }
}
