import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { DbModule } from './db/db.module';
import { PlatformModule } from './platform/platform.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { PartnersModule } from './modules/partners/partners.module';
import { TreasuryModule } from './modules/treasury/treasury.module';
import { BillingModule } from './modules/billing/billing.module';
import { StatementsModule } from './modules/statements/statements.module';
import { InvoicingModule } from './modules/invoicing/invoicing.module';
import { EbarimtModule } from './modules/ebarimt/ebarimt.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { FixedAssetsModule } from './modules/fixed-assets/fixed-assets.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { ArapModule } from './modules/arap/arap.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { PracticeModule } from './modules/dashboard/practice.module';
import { AdminModule } from './modules/admin/admin.module';
import { DataImportModule } from './modules/data-import/data-import.module';

@Controller('health')
class HealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    EventEmitterModule.forRoot(),
    DbModule,
    // PracticeModule PlatformModule-аас ӨМНӨ: GET /companies/overview нь platform-ын GET /companies/:id-д баригдахгүй (route бүртгэлийн дараалал)
    PracticeModule,
    PlatformModule,
    DashboardModule,
    LedgerModule,
    PartnersModule,
    TreasuryModule,
    BillingModule,
    StatementsModule,
    InvoicingModule,
    EbarimtModule,
    InventoryModule,
    FixedAssetsModule,
    PayrollModule,
    ArapModule,
    DataImportModule,
    AdminModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
