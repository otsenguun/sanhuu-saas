import { Module } from '@nestjs/common';
import { InventoryDocumentsService } from './documents/inventory-documents.service';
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
  ],
  controllers: [
    // --- агент A ---
    // --- агент B ---
  ],
  providers: [
    InventorySettingsService,
    // --- агент A ---
    // --- агент B ---
    InventoryDocumentsService,
  ],
  exports: [InventorySettingsService, InventoryDocumentsService],
})
export class InventoryModule {}
