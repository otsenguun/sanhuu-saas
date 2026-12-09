import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

/**
 * Эзэмшигч: admin агент. Платформын (SaaS оператор) админ API — `@PlatformAdmin()` (is_platform_admin + 2FA).
 * Зөвхөн platform/billing schema (RLS-гүй) + ledger-ийн идэвхийн тоо (компани тус бүрийн withTenant-аар).
 */
@Module({ imports: [BillingModule], controllers: [AdminController], providers: [AdminService] })
export class AdminModule {}
