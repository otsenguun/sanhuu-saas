import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { InventoryDocumentsController } from './documents/inventory-documents.controller';
import { InventoryPostingService } from './posting/inventory-posting.service';
import { InventoryDocumentsService } from './documents/inventory-documents.service';
import { InventoryOpeningController } from './opening/inventory-opening.controller';
import { InventoryOpeningService } from './opening/inventory-opening.service';
import { ItemsController } from './items/items.controller';
import { ItemsService } from './items/items.service';
import { InventoryReportsController } from './reports/inventory-reports.controller';
import { InventoryReportsService } from './reports/inventory-reports.service';
import { InventorySettingsController } from './settings/settings.controller';
import { WarehousesController } from './warehouses/warehouses.controller';
import { WarehousesService } from './warehouses/warehouses.service';
import { InventorySettingsService } from './settings/inventory-settings.service';

/**
 * Бараа материал (Iteration 7). Хуваарь:
 *   агент A — settings (controller, DTO, PUT), warehouses, items, reports
 *   агент B — documents (draft CRUD), posting (батлах/цуцлах, өртөг: weighted_average/FIFO, журнал)
 * Шинэ controller/provider-оо зөвхөн өөрийн блокт нэмнэ.
 * LedgerModule-ийн JournalService: ledger модуль export хийдэг эсэхийг шалгаад imports-д нэмнэ (агент B).
 */
@Module({
  imports: [
    // --- агент B ---
    LedgerModule,
  ],
  controllers: [
    // --- агент A ---
    InventorySettingsController,
    WarehousesController,
    ItemsController,
    InventoryReportsController,
    // --- агент B ---
    InventoryDocumentsController,
    InventoryOpeningController,
  ],
  providers: [
    InventorySettingsService,
    // --- агент A ---
    WarehousesService,
    ItemsService,
    InventoryReportsService,
    // --- агент B ---
    InventoryDocumentsService,
    InventoryPostingService,
    InventoryOpeningService,
  ],
  exports: [InventorySettingsService, InventoryDocumentsService, InventoryPostingService, ItemsService],
})
export class InventoryModule {}
