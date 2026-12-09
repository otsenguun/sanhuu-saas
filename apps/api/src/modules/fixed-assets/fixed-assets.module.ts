import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { AssetsService } from './assets/assets.service';
import { CategoriesService } from './categories/categories.service';
import { FixedAssetsController } from './fixed-assets.controller';
import { RegisterService } from './reports/register.service';
import { FaSettingsService } from './settings/fa-settings.service';
import { DepreciationController } from './depreciation/depreciation.controller';
import { DepreciationService } from './depreciation/depreciation.service';

/**
 * Үндсэн хөрөнгө (Iteration 8). Хуваарь:
 *   агент A — settings, categories (+ стандарт seed), assets CRUD, activate, dispose/cancel-disposal, register тайлан
 *   агент B — domain/depreciation.ts (төлөвлөгөөт хуримтлал S(M), татварын), depreciation runs (preview/post/cancel),
 *             asset schedule, depreciation тайлан
 * Шинэ controller/provider-оо зөвхөн өөрийн блокт нэмнэ. JournalService — LedgerModule-оос.
 */
@Module({
  imports: [LedgerModule],
  controllers: [
    // --- агент A ---
    FixedAssetsController,
    // --- агент B ---
    DepreciationController,
  ],
  providers: [
    // --- агент A ---
    FaSettingsService,
    CategoriesService,
    AssetsService,
    RegisterService,
    // --- агент B ---
    DepreciationService,
  ],
  exports: [AssetsService, FaSettingsService],
})
export class FixedAssetsModule {}
