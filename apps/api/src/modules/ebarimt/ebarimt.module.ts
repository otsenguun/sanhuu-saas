import { Module } from '@nestjs/common';
import { EbarimtController } from './ebarimt.controller';
import { PosApiClient, TinLookupClient } from './posapi/posapi.client';
import { HttpPosApiClient, HttpTinLookupClient } from './posapi/http-posapi.client';
import { ReceiptsService } from './receipts/receipts.service';
import { EbarimtSettingsService } from './settings/ebarimt-settings.service';

/**
 * Эзэмшигч: ebarimt агент. e-barimt (ТЕГ PosAPI 3.0) баримт хэвлэх/буцаах, тохиргоо, дахин илгээх.
 * Борлуулалтын нэхэмжлэхийн SALES_INVOICE_POSTED / SALES_INVOICE_CANCELLED event-ийг сонсоно (ebarimt.constants.ts).
 * Гадны PosAPI: `PosApiClient` provider-ийг солиход хангалттай (тест); ТТД хайлт: `TinLookupClient`.
 */
@Module({
  controllers: [EbarimtController],
  providers: [
    EbarimtSettingsService,
    ReceiptsService,
    { provide: PosApiClient, useClass: HttpPosApiClient },
    { provide: TinLookupClient, useClass: HttpTinLookupClient },
  ],
  exports: [ReceiptsService, PosApiClient, TinLookupClient],
})
export class EbarimtModule {}
