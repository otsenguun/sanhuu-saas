import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import {
  type AccountMappingReport,
  type AccountMappingRow,
  type CashFlowReport,
  type EquityChangesReport,
  FinancialPositionQuery,
  type FinancialPositionReport,
  IncomeStatementQuery,
  type IncomeStatementReport,
  UpdateAccountMappingInput,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { STATEMENTS_SETUP_ROLES } from '../statements.common';
import { StatementsService } from './statements.service';

@Controller('statements')
export class StatementsController {
  constructor(private readonly statements: StatementsService) {}

  /** СБТ: date-ийн эцсийн үлдэгдэл + өмнөх тайлант жилийн эцэс */
  @Get('financial-position')
  @TenantScoped()
  financialPosition(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(FinancialPositionQuery)) q: FinancialPositionQuery,
  ): Promise<FinancialPositionReport> {
    return this.statements.financialPosition(company.id, q.date);
  }

  /** ОДТ: [from, to] + ижил урттай өмнөх хугацаа */
  @Get('income')
  @TenantScoped()
  income(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(IncomeStatementQuery)) q: IncomeStatementQuery,
  ): Promise<IncomeStatementReport> {
    return this.statements.income(company.id, q.from, q.to);
  }

  /** Iteration 12: МГТ (шууд арга): [from, to] + ижил урттай өмнөх хугацаа */
  @Get('cash-flow')
  @TenantScoped()
  cashFlow(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(IncomeStatementQuery)) q: IncomeStatementQuery,
  ): Promise<CashFlowReport> {
    return this.statements.cashFlow(company.id, q.from, q.to);
  }

  /** Iteration 12: ӨӨТ: [from, to] */
  @Get('equity-changes')
  @TenantScoped()
  equityChanges(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(IncomeStatementQuery)) q: IncomeStatementQuery,
  ): Promise<EquityChangesReport> {
    return this.statements.equityChanges(company.id, q.from, q.to);
  }

  @Get('account-mapping')
  @TenantScoped()
  accountMapping(@CurrentCompany() company: CompanyContext): Promise<AccountMappingReport> {
    return this.statements.accountMapping(company.id);
  }

  @Put('account-mapping/:accountId')
  @TenantScoped(...STATEMENTS_SETUP_ROLES)
  updateAccountMapping(
    @CurrentCompany() company: CompanyContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body(new ZodPipe(UpdateAccountMappingInput)) body: UpdateAccountMappingInput,
  ): Promise<AccountMappingRow> {
    return this.statements.updateAccountMapping(company.id, accountId, body.lineCode);
  }
}
