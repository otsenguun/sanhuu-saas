import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  type AnnualPayrollReport,
  type Employee,
  EmployeeInput,
  EmployeeListQuery,
  type Paginated,
  type PayrollParameters,
  type PayrollSettings,
  PayrollSettingsInput,
} from '@sanhuu/shared';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../platform/auth/tenant';
import { EmployeesService } from './employees/employees.service';
import { PayrollParametersService } from './parameters/parameters.service';
import { PAYROLL_SETTINGS_ROLES, PAYROLL_WRITE_ROLES } from './payroll.constants';
import { PayrollAnnualService } from './reports/annual.service';
import { PayrollSettingsService } from './settings/payroll-settings.service';

const ParametersQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Огноо буруу (YYYY-MM-DD)').optional() });
type ParametersQuery = z.infer<typeof ParametersQuery>;
const AnnualQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
type AnnualQuery = z.infer<typeof AnnualQuery>;

@Controller('payroll')
export class PayrollController {
  constructor(
    private readonly parameters: PayrollParametersService,
    private readonly settings: PayrollSettingsService,
    private readonly employees: EmployeesService,
    private readonly annual: PayrollAnnualService,
  ) {}

  @Get('parameters')
  @TenantScoped()
  getParameters(@Query(new ZodPipe(ParametersQuery)) q: ParametersQuery): Promise<PayrollParameters> {
    const date = q.date ?? new Date().toISOString().slice(0, 10);
    if (Number.isNaN(Date.parse(date))) throw new BadRequestException('Огноо буруу');
    return this.parameters.forDate(date);
  }

  @Get('settings')
  @TenantScoped()
  getSettings(@CurrentCompany() c: CompanyContext): Promise<PayrollSettings> {
    return this.settings.get(c.id);
  }

  @Put('settings')
  @TenantScoped(...PAYROLL_SETTINGS_ROLES)
  updateSettings(@CurrentCompany() c: CompanyContext, @Body(new ZodPipe(PayrollSettingsInput)) body: PayrollSettingsInput): Promise<PayrollSettings> {
    return this.settings.update(c.id, body);
  }

  @Get('employees')
  @TenantScoped()
  listEmployees(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(EmployeeListQuery)) q: EmployeeListQuery): Promise<Paginated<Employee>> {
    return this.employees.list(c.id, q);
  }

  @Post('employees')
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  createEmployee(@CurrentCompany() c: CompanyContext, @Body(new ZodPipe(EmployeeInput)) body: EmployeeInput): Promise<Employee> {
    return this.employees.create(c.id, body);
  }

  @Get('employees/:id')
  @TenantScoped()
  getEmployee(@CurrentCompany() c: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<Employee> {
    return this.employees.get(c.id, id);
  }

  @Put('employees/:id')
  @TenantScoped(...PAYROLL_WRITE_ROLES)
  updateEmployee(
    @CurrentCompany() c: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(EmployeeInput)) body: EmployeeInput,
  ): Promise<Employee> {
    return this.employees.update(c.id, id, body);
  }

  @Get('reports/annual')
  @TenantScoped()
  annualReport(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(AnnualQuery)) q: AnnualQuery): Promise<AnnualPayrollReport> {
    return this.annual.annual(c.id, q.year);
  }
}
