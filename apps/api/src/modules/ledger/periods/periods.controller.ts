import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CreateFiscalYearInput, type FiscalPeriod } from '@sanhuu/shared';
import { z } from 'zod';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { PERIOD_CLOSE_ROLES, PERIOD_REOPEN_ROLES } from '../ledger.common';
import { PeriodsService } from './periods.service';

/** GET /ledger/periods?year=2026 (гэрээнд query schema байхгүй тул энд тодорхойлов) */
const PeriodsQuery = z.object({ year: z.coerce.number().int().min(1000).max(9999).optional() });
type PeriodsQuery = z.infer<typeof PeriodsQuery>;

@Controller('ledger/periods')
export class PeriodsController {
  constructor(private readonly periods: PeriodsService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe(PeriodsQuery)) q: PeriodsQuery): Promise<FiscalPeriod[]> {
    return this.periods.list(company.id, q.year);
  }

  /** Шинэ тайлант жилийн 12 үе (owner, chief_accountant) */
  @Post('years')
  @TenantScoped(...PERIOD_CLOSE_ROLES)
  createYear(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(CreateFiscalYearInput)) body: CreateFiscalYearInput,
  ): Promise<FiscalPeriod[]> {
    return this.periods.createYear(company.id, body.year);
  }

  @Post(':id/close')
  @HttpCode(200)
  @TenantScoped(...PERIOD_CLOSE_ROLES)
  close(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<FiscalPeriod> {
    return this.periods.close(company.id, id, user.id);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @TenantScoped(...PERIOD_REOPEN_ROLES)
  reopen(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<FiscalPeriod> {
    return this.periods.reopen(company.id, id);
  }
}
