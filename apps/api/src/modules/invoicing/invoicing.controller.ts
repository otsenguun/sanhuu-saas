import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  AgingQuery,
  type AgingReport,
  AllocationInput,
  AllocationQuery,
  type InvoicingSettings,
  InvoicingSettingsInput,
  type PaymentAllocation,
  type StatementOfAccount,
  StatementQuery,
  type TaxRate,
  TaxRateQuery,
  type UnallocatedPayment,
  UnallocatedPaymentsQuery,
  type VatRegister,
  VatRegisterQuery,
} from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../platform/auth/tenant';
import { AllocationsService } from './allocations/allocations.service';
import { INVOICING_SETTINGS_ROLES, INVOICING_WRITE_ROLES } from './invoicing.common';
import { InvoicingReportsService } from './reports/invoicing-reports.service';
import { InvoicingSettingsService } from './settings/settings.service';
import { TaxRatesService } from './settings/tax-rates.service';

/** Тохиргоо, татварын хувь, төлбөрийн тулгалт, тайлан */
@Controller('invoicing')
export class InvoicingController {
  constructor(
    private readonly settings: InvoicingSettingsService,
    private readonly rates: TaxRatesService,
    private readonly allocations: AllocationsService,
    private readonly reports: InvoicingReportsService,
  ) {}

  @Get('settings')
  @TenantScoped()
  getSettings(@CurrentCompany() company: CompanyContext): Promise<InvoicingSettings> {
    return this.settings.get(company.id);
  }

  @Put('settings')
  @TenantScoped(...INVOICING_SETTINGS_ROLES)
  updateSettings(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(InvoicingSettingsInput)) body: InvoicingSettingsInput,
  ): Promise<InvoicingSettings> {
    return this.settings.update(company.id, body);
  }

  @Get('tax-rates')
  @TenantScoped()
  taxRates(@Query(new ZodPipe(TaxRateQuery)) q: TaxRateQuery): Promise<TaxRate[]> {
    return this.rates.list(q.code);
  }

  @Get('allocations')
  @TenantScoped()
  listAllocations(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(AllocationQuery)) q: AllocationQuery,
  ): Promise<PaymentAllocation[]> {
    return this.allocations.list(company.id, q);
  }

  @Post('allocations')
  @TenantScoped(...INVOICING_WRITE_ROLES)
  allocate(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(AllocationInput)) body: AllocationInput,
  ): Promise<PaymentAllocation> {
    return this.allocations.create(company.id, user.id, body);
  }

  @Delete('allocations/:id')
  @HttpCode(204)
  @TenantScoped(...INVOICING_WRITE_ROLES)
  async removeAllocation(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.allocations.remove(company.id, id);
  }

  @Get('unallocated-payments')
  @TenantScoped()
  unallocated(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(UnallocatedPaymentsQuery)) q: UnallocatedPaymentsQuery,
  ): Promise<UnallocatedPayment[]> {
    return this.allocations.unallocated(company.id, q);
  }

  @Get('reports/aging')
  @TenantScoped()
  aging(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe(AgingQuery)) q: AgingQuery): Promise<AgingReport> {
    return this.reports.aging(company.id, q);
  }

  @Get('reports/statement')
  @TenantScoped()
  statement(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(StatementQuery)) q: StatementQuery,
  ): Promise<StatementOfAccount> {
    return this.reports.statement(company.id, q);
  }

  @Get('reports/vat-register')
  @TenantScoped()
  vatRegister(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(VatRegisterQuery)) q: VatRegisterQuery,
  ): Promise<VatRegister> {
    return this.reports.vatRegister(company.id, q);
  }
}
