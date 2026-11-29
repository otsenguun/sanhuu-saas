import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { CashBankAccountsController } from './accounts/cash-bank-accounts.controller';
import { CashBankAccountsService } from './accounts/cash-bank-accounts.service';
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
  imports: [LedgerModule],
  controllers: [CashBankAccountsController, TemplatesController, DocumentsController, TransfersController],
  providers: [CashBankAccountsService, TemplatesService, DocumentsService, TransfersService, TreasurySetupService],
  exports: [TreasurySetupService],
})
export class TreasuryModule {}
