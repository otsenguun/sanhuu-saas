import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';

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
    // --- агент B ---
  ],
  providers: [
    // --- агент A ---
    // --- агент B ---
  ],
})
export class FixedAssetsModule {}
