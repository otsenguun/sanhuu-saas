import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  CreatePayrollRunInput,
  PayrollLineInput,
  type PayrollRun,
  type PayrollRunSummary,
  type Payslip,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { PAYROLL_WRITE_ROLES } from '../payroll.constants';
import { PayrollRunsService } from './payroll-runs.service';

@RequiresModule('payroll')
@Controller('payroll/runs')
export class PayrollRunsController {
  constructor(private readonly svc: PayrollRunsService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext): Promise<PayrollRunSummary[]> {
    return this.svc.list(company.id);
  }

  @Post()
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(CreatePayrollRunInput)) body: CreatePayrollRunInput,
  ): Promise<PayrollRun> {
    return this.svc.create(company.id, user.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<PayrollRun> {
    return this.svc.get(company.id, id);
  }

  @Put(':id/lines/:lineId')
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  updateLine(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodPipe(PayrollLineInput)) body: PayrollLineInput,
  ): Promise<PayrollRun> {
    return this.svc.updateLine(company.id, id, lineId, body);
  }

  @Post(':id/refresh')
  @HttpCode(200)
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  refresh(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<PayrollRun> {
    return this.svc.refresh(company.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  remove(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.svc.remove(company.id, id);
  }

  @Post(':id/post')
  @HttpCode(200)
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  post(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PayrollRun> {
    return this.svc.post(company.id, user.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  cancel(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PayrollRun> {
    return this.svc.cancel(company.id, user.id, id);
  }

  @Get(':id/payslips/:employeeId')
  @TenantScoped()
  payslip(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
  ): Promise<Payslip> {
    return this.svc.payslip(company.id, id, employeeId);
  }
}
