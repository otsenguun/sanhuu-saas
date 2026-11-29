import { Controller, Get, Query } from '@nestjs/common';
import {
  DateRangeQuery,
  GeneralLedgerQuery,
  type GeneralLedger,
  PartnerBalanceQuery,
  type PartnerBalanceReport,
  type TrialBalance,
} from '@sanhuu/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { ReportsService } from './reports.service';

@Controller('ledger/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('trial-balance')
  @TenantScoped()
  trialBalance(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(DateRangeQuery)) q: z.infer<typeof DateRangeQuery>,
  ): Promise<TrialBalance> {
    return this.reports.trialBalance(company.id, q.from, q.to);
  }

  @Get('general-ledger')
  @TenantScoped()
  generalLedger(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(GeneralLedgerQuery)) q: z.infer<typeof GeneralLedgerQuery>,
  ): Promise<GeneralLedger> {
    return this.reports.generalLedger(company.id, q.accountId, q.from, q.to);
  }

  /** Авлага/өглөгийн товчоо (данс × харилцагч) */
  @Get('partner-balances')
  @TenantScoped()
  partnerBalances(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(PartnerBalanceQuery)) q: PartnerBalanceQuery,
  ): Promise<PartnerBalanceReport> {
    return this.reports.partnerBalances(company.id, q);
  }
}
