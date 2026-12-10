import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { CompaniesOverviewController } from './companies-overview.controller';
import { CompaniesOverviewService } from './companies-overview.service';
import { DashboardModule } from './dashboard.module';

/**
 * Нягтлан оффисын олон компанийн самбар: GET /api/companies/overview (dashboard агентын өмч).
 * AppModule-д энэ модуль PlatformModule-аас ӨМНӨ жагсах ёстой — platform-ын `GET /companies/:id`-д баригдахгүйн тулд.
 * (Тусдаа модуль: DashboardModule-ийг platform/billing-ээс хамааралгүй хэвээр хадгална.)
 */
@Module({
  imports: [DashboardModule, BillingModule],
  controllers: [CompaniesOverviewController],
  providers: [CompaniesOverviewService],
})
export class PracticeModule {}
