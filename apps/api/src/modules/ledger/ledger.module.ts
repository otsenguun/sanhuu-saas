import { Module } from '@nestjs/common';
import { AccountsController } from './accounts/accounts.controller';
import { AccountsService } from './accounts/accounts.service';
import { JournalController } from './journal/journal.controller';
import { JournalService } from './journal/journal.service';
import { PeriodsController } from './periods/periods.controller';
import { PeriodsService } from './periods/periods.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { LedgerSetupService } from './setup/ledger-setup.service';

/** Эзэмшигч: ledger агент. Дансны төлөвлөгөө, тайлант үе, журнал, гүйлгээ баланс, ерөнхий дэвтэр. */
@Module({
  controllers: [AccountsController, PeriodsController, JournalController, ReportsController],
  providers: [AccountsService, PeriodsService, JournalService, ReportsService, LedgerSetupService],
  exports: [AccountsService, JournalService, ReportsService, LedgerSetupService],
})
export class LedgerModule {}
