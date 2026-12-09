import { Module } from '@nestjs/common';
import { ArapModule } from '../arap/arap.module';
import { LedgerModule } from '../ledger/ledger.module';
import { CashBankAccountsController } from './accounts/cash-bank-accounts.controller';
import { CashBankAccountsService } from './accounts/cash-bank-accounts.service';
import { BankStatementsController } from './bank-statements/bank-statements.controller';
import { BankStatementsService } from './bank-statements/bank-statements.service';
import { DocumentsController } from './documents/documents.controller';
import { DocumentsService } from './documents/documents.service';
import { TreasurySetupService } from './setup/treasury-setup.service';
import { TemplatesController } from './templates/templates.controller';
import { TemplatesService } from './templates/templates.service';
import { TransfersController } from './transfers/transfers.controller';
import { TransfersService } from './transfers/transfers.service';

/**
 * Эзэмшигч: ledger+treasury агент (Iteration 2). Касс, харилцах, гүйлгээний загвар, мөнгөн баримт, дотоод шилжүүлэг,
 * кассын дэвтэр. Журналын бичилтийг LedgerModule-ийн JournalService.createPostedEntry / reverseEntry-ээр
 * (өөрийн transaction дотор, source=treasury) үүсгэнэ.
 */
@Module({
  imports: [LedgerModule, ArapModule],
  controllers: [CashBankAccountsController, TemplatesController, DocumentsController, TransfersController, BankStatementsController],
  providers: [CashBankAccountsService, TemplatesService, DocumentsService, TransfersService, TreasurySetupService, BankStatementsService],
  exports: [TreasurySetupService],
})
export class TreasuryModule {}
