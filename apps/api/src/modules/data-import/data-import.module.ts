import { Module } from '@nestjs/common';
import { FixedAssetsModule } from '../fixed-assets/fixed-assets.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PartnersModule } from '../partners/partners.module';
import { PayrollModule } from '../payroll/payroll.module';
import { StatementsModule } from '../statements/statements.module';
import { DataImportController } from './data-import.controller';
import { DataImportService } from './data-import.service';

/**
 * Excel-ээс өгөгдөл импорт (Iteration 17). Одоо байгаа үйлчилгээнүүдийн `createInTx`/`insertInTx`/`replaceInTx`-ийг
 * нэг withTenant transaction дотор дуудна (бүгд эсвэл юу ч үгүй). Contract: packages/shared/src/contracts/data-import.ts
 */
@Module({
  imports: [PartnersModule, InventoryModule, PayrollModule, FixedAssetsModule, StatementsModule],
  controllers: [DataImportController],
  providers: [DataImportService],
})
export class DataImportModule {}
