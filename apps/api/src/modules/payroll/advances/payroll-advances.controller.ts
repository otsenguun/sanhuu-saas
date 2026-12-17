import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  CancelPayrollAdvanceInput,
  type PayrollAdvance,
  PayrollAdvanceInput,
  type PayrollAdvanceSummary,
  PayrollAdvancesQuery,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { PAYROLL_WRITE_ROLES } from '../payroll.constants';
import { PayrollAdvancesService } from './payroll-advances.service';

@RequiresModule('payroll')
@Controller('payroll/advances')
export class PayrollAdvancesController {
  constructor(private readonly svc: PayrollAdvancesService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe(PayrollAdvancesQuery)) q: PayrollAdvancesQuery): Promise<PayrollAdvanceSummary[]> {
    return this.svc.list(company.id, q);
  }

  @Post()
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(PayrollAdvanceInput)) body: PayrollAdvanceInput,
  ): Promise<PayrollAdvance> {
    return this.svc.create(company.id, user.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<PayrollAdvance> {
    return this.svc.get(company.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  cancel(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(CancelPayrollAdvanceInput)) body: CancelPayrollAdvanceInput,
  ): Promise<PayrollAdvance> {
    return this.svc.cancel(company.id, user.id, id, body);
  }
}
