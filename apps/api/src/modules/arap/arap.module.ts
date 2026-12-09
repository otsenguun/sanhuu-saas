import { Module } from '@nestjs/common';
import { ArapController } from './arap.controller';
import { ArapService } from './arap.service';
import { SettlementService } from './settlement.service';

/**
 * Эзэмшигч: arap агент. Авлага/өглөгийн нээлттэй тооцоо: тооцооны дансны журналын мөр бүр нээлттэй мөр,
 * тулгалт (arap.settlements) нь Дт мөрийг Кт мөртэй хаана. SettlementService-ийг invoicing г.м. модуль ашиглана.
 * LedgerModule-д хамааралгүй (ledger нь сторно үед тулгалтыг шууд SQL-ээр бичнэ).
 */
@Module({
  controllers: [ArapController],
  providers: [ArapService, SettlementService],
  exports: [SettlementService, ArapService],
})
export class ArapModule {}
