import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  type AssetSchedule,
  type DepreciationReport,
  DepreciationReportQuery,
  type DepreciationRun,
  type DepreciationRunDetail,
  DepreciationRunInput,
  type DepreciationRunPreview,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { FA_WRITE_ROLES } from '../fixed-assets.constants';
import { DepreciationService } from './depreciation.service';

@RequiresModule('fixed_assets')
@Controller('fixed-assets')
export class DepreciationController {
  constructor(private readonly svc: DepreciationService) {}

  @Get('depreciation-runs')
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext): Promise<DepreciationRun[]> {
    return this.svc.list(company.id);
  }

  @Post('depreciation-runs/preview')
  @HttpCode(200)
  @TenantScoped()
  preview(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(DepreciationRunInput)) body: DepreciationRunInput,
  ): Promise<DepreciationRunPreview> {
    return this.svc.preview(company.id, body.year, body.month);
  }

  @Post('depreciation-runs')
  @TenantScoped(...FA_WRITE_ROLES)
  post(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(DepreciationRunInput)) body: DepreciationRunInput,
  ): Promise<DepreciationRun> {
    return this.svc.post(company.id, user.id, body.year, body.month);
  }

  @Get('depreciation-runs/:id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<DepreciationRunDetail> {
    return this.svc.get(company.id, id);
  }

  @Post('depreciation-runs/:id/cancel')
  @HttpCode(200)
  @TenantScoped(...FA_WRITE_ROLES)
  cancel(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<DepreciationRun> {
    return this.svc.cancel(company.id, user.id, id);
  }

  @Get('assets/:id/schedule')
  @TenantScoped()
  schedule(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<AssetSchedule> {
    return this.svc.schedule(company.id, id);
  }

  @Get('reports/depreciation')
  @TenantScoped()
  report(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(DepreciationReportQuery)) q: DepreciationReportQuery,
  ): Promise<DepreciationReport> {
    return this.svc.report(company.id, q);
  }
}
