import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  type EffectiveRate,
  EffectiveRateQuery,
  type ExchangeRate,
  ExchangeRateQuery,
  FxRevaluationQuery,
  type FxRevaluationPreview,
  type JournalEntry,
  PostFxRevaluationInput,
  UpsertExchangeRatesInput,
} from '@sanhuu/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { LEDGER_WRITE_ROLES } from '../ledger.common';
import { FxService } from './fx.service';

/** Iteration 11: ханш, ханшийн тэгшитгэл */
@Controller('ledger')
export class FxController {
  constructor(private readonly fx: FxService) {}

  @Get('exchange-rates')
  @TenantScoped()
  listRates(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(ExchangeRateQuery)) q: ExchangeRateQuery,
  ): Promise<ExchangeRate[]> {
    return this.fx.listRates(company.id, q);
  }

  @Get('exchange-rates/effective')
  @TenantScoped()
  effective(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(EffectiveRateQuery)) q: z.infer<typeof EffectiveRateQuery>,
  ): Promise<EffectiveRate> {
    return this.fx.effectiveRate(company.id, q.currency, q.date);
  }

  @Put('exchange-rates')
  @TenantScoped(...LEDGER_WRITE_ROLES)
  upsertRates(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(UpsertExchangeRatesInput)) body: UpsertExchangeRatesInput,
  ): Promise<ExchangeRate[]> {
    return this.fx.upsertRates(company.id, user.id, body);
  }

  @Delete('exchange-rates/:id')
  @HttpCode(204)
  @TenantScoped(...LEDGER_WRITE_ROLES)
  deleteRate(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.fx.deleteRate(company.id, id);
  }

  @Get('fx-revaluation')
  @TenantScoped()
  preview(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(FxRevaluationQuery)) q: z.infer<typeof FxRevaluationQuery>,
  ): Promise<FxRevaluationPreview> {
    return this.fx.preview(company.id, q.periodId);
  }

  @Post('fx-revaluation')
  @TenantScoped(...LEDGER_WRITE_ROLES)
  post(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(PostFxRevaluationInput)) body: PostFxRevaluationInput,
  ): Promise<JournalEntry> {
    return this.fx.post(company.id, user.id, body);
  }

  @Post('fx-revaluation/:entryId/cancel')
  @HttpCode(200)
  @TenantScoped(...LEDGER_WRITE_ROLES)
  cancel(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ): Promise<JournalEntry> {
    return this.fx.cancel(company.id, user.id, entryId);
  }
}
