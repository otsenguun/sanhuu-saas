import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BillingClock, SystemBillingClock } from './billing-clock';
import { EbarimtModule } from '../ebarimt/ebarimt.module';
import { BillingController } from './billing.controller';
import { BillingInvoicesService } from './billing-invoices.service';
import { BillingLifecycleService } from './billing-lifecycle.service';
import { BillingReceiptsService } from './billing-receipts.service';
import { PlansService } from './plans.service';
import { HttpQpayClient } from './qpay/http-qpay.client';
import { QpayClient } from './qpay/qpay.client';
import { EntitlementModule } from './entitlement.service';
import { ModuleEntitlementGuard } from './module-entitlement.guard';
import { SubscriptionWriteGuard } from './subscription-write.guard';
import { SubscriptionsService } from './subscriptions.service';

/**
 * Эзэмшигч: billing агент. Багц, захиалга (туршилт → active → grace → read_only), QPay төлбөр.
 * - COMPANY_CREATED → 30 хоногийн туршилт (Бизнес багц).
 * - APP_GUARD `SubscriptionWriteGuard`: read_only/cancelled компанийн tenant бичих хүсэлт → 402.
 * - APP_GUARD `ModuleEntitlementGuard`: `@RequiresModule(code)` — багцад ороогүй модулийн бичих хүсэлт → 403.
 * - Lifecycle job: энгийн interval scheduler (NODE_ENV=test үед идэвхгүй).
 * Гадны QPay: `QpayClient` provider-ийг солиход хангалттай (тест). Цаг: `BillingClock`.
 * Шаардлага: DbModule, PlatformModule (global), EventEmitterModule.forRoot().
 */
@Module({
  imports: [EbarimtModule, EntitlementModule],
  controllers: [BillingController],
  providers: [
    PlansService,
    SubscriptionsService,
    BillingInvoicesService,
    BillingLifecycleService,
    BillingReceiptsService,
    { provide: BillingClock, useClass: SystemBillingClock },
    { provide: QpayClient, useClass: HttpQpayClient },
    { provide: APP_GUARD, useClass: SubscriptionWriteGuard },
    { provide: APP_GUARD, useClass: ModuleEntitlementGuard },
  ],
  exports: [PlansService, SubscriptionsService, BillingReceiptsService, BillingClock],
})
export class BillingModule {}
