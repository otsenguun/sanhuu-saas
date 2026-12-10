import { Module } from '@nestjs/common';
import { AccountsController } from './accounts/accounts.controller';
import { AccountsService } from './accounts/accounts.service';
import { ClosingController } from './closing/closing.controller';
import { ClosingService } from './closing/closing.service';
import { FxController } from './fx/fx.controller';
import { FxService } from './fx/fx.service';
import { JournalController } from './journal/journal.controller';
import { JournalService } from './journal/journal.service';
import { PeriodsController } from './periods/periods.controller';
import { PeriodsService } from './periods/periods.service';
import { RecurringController } from './recurring/recurring.controller';
import { RecurringService } from './recurring/recurring.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { LedgerSetupService } from './setup/ledger-setup.service';

/** Эзэмшигч: ledger агент. Дансны төлөвлөгөө, тайлант үе, журнал, гүйлгээ баланс, ерөнхий дэвтэр, ханш (Iteration 11). */
@Module({
  controllers: [AccountsController, PeriodsController, JournalController, ReportsController, FxController, ClosingController, RecurringController],
  providers: [AccountsService, PeriodsService, JournalService, ReportsService, LedgerSetupService, FxService, ClosingService, RecurringService],
  exports: [AccountsService, JournalService, ReportsService, LedgerSetupService, FxService],
})
export class LedgerModule {}
