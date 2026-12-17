import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { EmployeesService } from './employees/employees.service';
import { PayrollController } from './payroll.controller';
import { PayrollAdvancesController } from './advances/payroll-advances.controller';
import { PayrollAdvancesService } from './advances/payroll-advances.service';
import { PayrollAnnualService } from './reports/annual.service';
import { PayrollRunsController } from './runs/payroll-runs.controller';
import { PayrollRunsService } from './runs/payroll-runs.service';
import { OrgUnitsService } from './org-units/org-units.service';
import { InsuredTypesService } from './parameters/insured-types.service';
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
    PayrollController,
    // --- агент B ---
    PayrollRunsController,
    PayrollAdvancesController,
  ],
  providers: [
    PayrollParametersService,
    InsuredTypesService,
    OrgUnitsService,
    PayrollSettingsService,
    // --- агент A ---
    EmployeesService,
    PayrollAnnualService,
    // --- агент B ---
    PayrollRunsService,
    PayrollAdvancesService,
  ],
  exports: [EmployeesService, OrgUnitsService, InsuredTypesService],
})
export class PayrollModule {}
