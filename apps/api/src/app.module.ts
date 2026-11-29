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
    PlatformModule,
    LedgerModule,
    PartnersModule,
    TreasuryModule,
    BillingModule,
    StatementsModule,
    InvoicingModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
