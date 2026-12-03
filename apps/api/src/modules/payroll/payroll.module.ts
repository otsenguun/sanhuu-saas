import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { PayrollParametersService } from './parameters/parameters.service';
import { PayrollSettingsService } from './settings/payroll-settings.service';

/**
 * Цалин (Iteration 9). Хуваарь:
 *   агент A — parameters endpoint, settings (DTO/PUT), employees, annual тайлан
 *   агент B — domain/payroll-calc.ts (цэвэр тооцоо), runs (create/refresh/line/delete/post/cancel), payslip
 * Шинэ controller/provider-оо зөвхөн өөрийн блокт нэмнэ. JournalService — LedgerModule-оос.
 */
@Module({
  imports: [LedgerModule],
  controllers: [
    // --- агент A ---
    // --- агент B ---
  ],
  providers: [
    PayrollParametersService,
    PayrollSettingsService,
    // --- агент A ---
    // --- агент B ---
  ],
})
export class PayrollModule {}
