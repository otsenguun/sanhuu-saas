import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  type ArapSummary,
  AutoSettleInput,
  type AutoSettleResult,
  CreateSettlementInput,
  type OpenItem,
  type OpenItemDetail,
  OpenItemQuery,
  type OpenItemPage,
  type Settlement,
} from '@sanhuu/shared';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../platform/auth/tenant';
import { ARAP_WRITE_ROLES } from './arap.domain';
import { ArapService } from './arap.service';

const SummaryQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Огноо буруу байна').optional() });

@Controller('arap')
export class ArapController {
  constructor(private readonly arap: ArapService) {}

  @Get('summary')
  @TenantScoped()
  summary(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe(SummaryQuery)) q: z.infer<typeof SummaryQuery>): Promise<ArapSummary> {
    return this.arap.summary(company.id, q.date);
  }

  @Get('items')
  @TenantScoped()
  items(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe(OpenItemQuery)) q: OpenItemQuery): Promise<OpenItemPage> {
    return this.arap.items(company.id, q);
  }

  @Get('items/:lineId')
  @TenantScoped()
  item(@CurrentCompany() company: CompanyContext, @Param('lineId', ParseUUIDPipe) lineId: string): Promise<OpenItemDetail> {
    return this.arap.item(company.id, lineId);
  }

  @Get('items/:lineId/candidates')
  @TenantScoped()
  candidates(@CurrentCompany() company: CompanyContext, @Param('lineId', ParseUUIDPipe) lineId: string): Promise<OpenItem[]> {
    return this.arap.candidates(company.id, lineId);
  }

  @Post('settlements')
  @TenantScoped(...ARAP_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(CreateSettlementInput)) body: CreateSettlementInput,
  ): Promise<Settlement> {
    return this.arap.createSettlement(company.id, user.id, body);
  }

  @Post('settlements/auto')
  @HttpCode(200)
  @TenantScoped(...ARAP_WRITE_ROLES)
  auto(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(AutoSettleInput)) body: AutoSettleInput,
  ): Promise<AutoSettleResult> {
    return this.arap.autoSettle(company.id, user.id, body);
  }

  @Delete('settlements/:id')
  @HttpCode(204)
  @TenantScoped(...ARAP_WRITE_ROLES)
  remove(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.arap.removeSettlement(company.id, id);
  }
}
