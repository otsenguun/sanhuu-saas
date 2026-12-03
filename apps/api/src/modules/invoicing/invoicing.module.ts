import { Module } from '@nestjs/common';
import { ArapModule } from '../arap/arap.module';
import { InventoryModule } from '../inventory/inventory.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PartnersModule } from '../partners/partners.module';
import { AllocationsService } from './allocations/allocations.service';
import { PurchaseInvoicesController, SalesInvoicesController } from './invoices/invoices.controller';
import { InvoicesService } from './invoices/invoices.service';
import { InvoicingController } from './invoicing.controller';
import { InvoicingReportsService } from './reports/invoicing-reports.service';
import { InvoicingSettingsService } from './settings/settings.service';
import { TaxRatesService } from './settings/tax-rates.service';

/**
 * Эзэмшигч: invoicing агент. Борлуулалт/худалдан авалтын нэхэмжлэх, төлбөрийн тулгалт, насжилт, тооцоо нийлсэн акт,
 * НӨАТ-ын бүртгэл. Журналын бичилтийг JournalService.createPostedEntry / reverseEntry-ээр (source='invoicing')
 * үүсгэнэ; treasury-ийн мөнгөн баримтыг зөвхөн уншина (тулгалтад). LEDGER_INITIALIZED-д тохиргоо үүсгэнэ.
 */
@Module({
  imports: [ArapModule, LedgerModule, PartnersModule, InventoryModule],
  controllers: [SalesInvoicesController, PurchaseInvoicesController, InvoicingController],
  providers: [InvoicesService, AllocationsService, InvoicingReportsService, InvoicingSettingsService, TaxRatesService],
  exports: [InvoicingSettingsService],
})
export class InvoicingModule {}
