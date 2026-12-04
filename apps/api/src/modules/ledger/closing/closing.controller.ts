import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  CancelYearEndCloseInput,
  type PeriodCloseChecklist,
  YearEndCloseInput,
  type YearEndClosePreview,
  YearEndCloseQuery,
} from '@sanhuu/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { PERIOD_CLOSE_ROLES } from '../ledger.common';
import { ClosingService } from './closing.service';

/** Iteration 11b: сарын хаалтын шалгах жагсаалт, жилийн хаалт */
@Controller('ledger')
export class ClosingController {
  constructor(private readonly closing: ClosingService) {}

  @Get('periods/:id/close-checklist')
  @TenantScoped()
  checklist(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<PeriodCloseChecklist> {
    return this.closing.checklist(company.id, id);
  }

  @Get('year-end-close')
  @TenantScoped()
  preview(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(YearEndCloseQuery)) q: z.infer<typeof YearEndCloseQuery>,
  ): Promise<YearEndClosePreview> {
    return this.closing.yearPreview(company.id, q.fiscalYear);
  }

  @Post('year-end-close')
  @HttpCode(200)
  @TenantScoped(...PERIOD_CLOSE_ROLES)
  close(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(YearEndCloseInput)) body: YearEndCloseInput,
  ): Promise<YearEndClosePreview> {
    return this.closing.yearClose(company.id, user.id, body);
  }

  @Post('year-end-close/cancel')
  @HttpCode(200)
  @TenantScoped(...PERIOD_CLOSE_ROLES)
  cancel(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(CancelYearEndCloseInput)) body: CancelYearEndCloseInput,
  ): Promise<YearEndClosePreview> {
    return this.closing.cancelYearClose(company.id, user.id, body.fiscalYear);
  }
}
