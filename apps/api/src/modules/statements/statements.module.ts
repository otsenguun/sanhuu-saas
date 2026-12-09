import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { OpeningBalancesController } from './opening/opening-balances.controller';
import { OpeningBalancesService } from './opening/opening-balances.service';
import { StatementsController } from './reports/statements.controller';
import { StatementsService } from './reports/statements.service';

/**
 * Эзэмшигч: statements агент. СБТ, ОДТ (тодорхойлолт: definition/mn-statement-lines.json), дансны тайлангийн
 * мөрийн холбоос, эхний үлдэгдэл (JournalService.createPostedEntry / reverseEntry, source='opening').
 */
@Module({
  imports: [LedgerModule],
  controllers: [StatementsController, OpeningBalancesController],
  providers: [StatementsService, OpeningBalancesService],
  exports: [OpeningBalancesService],
})
export class StatementsModule {}
