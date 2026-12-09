import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  type BankRule,
  BankRuleInput,
  type BankStatementImport,
  BankStatementImportInput,
  BankStatementImportProfile,
  type BankStatementImportResult,
  type BankStatementLine,
  BankStatementLineQuery,
  type BulkPostResult,
  type CompanyRole,
  type Paginated,
  PostBankStatementLineInput,
} from '@sanhuu/shared';
import { z } from 'zod';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { BankStatementsService } from './bank-statements.service';

/** Банкны хуулга, дүрэм бичих эрх (кассчин хамаарахгүй). Унших — бүх гишүүн. */
export const BANK_WRITE_ROLES: CompanyRole[] = ['owner', 'chief_accountant', 'accountant'];

const PostSuggestedInput = z.object({ ids: z.array(z.uuid()).min(1).max(500) });

@Controller('treasury')
export class BankStatementsController {
  constructor(private readonly service: BankStatementsService) {}

  @Get('accounts/:id/import-profile')
  @TenantScoped()
  getProfile(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BankStatementImportProfile | null> {
    return this.service.getProfile(company.id, id);
  }

  @Put('accounts/:id/import-profile')
  @TenantScoped(...BANK_WRITE_ROLES)
  putProfile(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(BankStatementImportProfile)) body: BankStatementImportProfile,
  ): Promise<BankStatementImportProfile> {
    return this.service.putProfile(company.id, id, body);
  }

  @Post('bank-statements/import')
  @TenantScoped(...BANK_WRITE_ROLES)
  import(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(BankStatementImportInput)) body: BankStatementImportInput,
  ): Promise<BankStatementImportResult> {
    return this.service.import(company.id, user.id, body);
  }

  @Get('bank-statements/imports')
  @TenantScoped()
  imports(
    @CurrentCompany() company: CompanyContext,
    @Query('cashBankAccountId') cashBankAccountId?: string,
  ): Promise<BankStatementImport[]> {
    return this.service.listImports(company.id, z.uuid().safeParse(cashBankAccountId).data);
  }

  @Get('bank-statements/lines')
  @TenantScoped()
  lines(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(BankStatementLineQuery)) q: BankStatementLineQuery,
  ): Promise<Paginated<BankStatementLine>> {
    return this.service.listLines(company.id, q);
  }

  @Post('bank-statements/lines/post-suggested')
  @HttpCode(200)
  @TenantScoped(...BANK_WRITE_ROLES)
  postSuggested(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(PostSuggestedInput)) body: z.infer<typeof PostSuggestedInput>,
  ): Promise<BulkPostResult> {
    return this.service.postSuggested(company.id, user.id, body.ids);
  }

  @Post('bank-statements/lines/:id/post')
  @HttpCode(200)
  @TenantScoped(...BANK_WRITE_ROLES)
  post(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(PostBankStatementLineInput)) body: PostBankStatementLineInput,
  ): Promise<BankStatementLine> {
    return this.service.postLine(company.id, user.id, id, body);
  }

  @Post('bank-statements/lines/:id/ignore')
  @HttpCode(200)
  @TenantScoped(...BANK_WRITE_ROLES)
  ignore(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<BankStatementLine> {
    return this.service.ignoreLine(company.id, id);
  }

  @Post('bank-statements/lines/:id/restore')
  @HttpCode(200)
  @TenantScoped(...BANK_WRITE_ROLES)
  restore(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<BankStatementLine> {
    return this.service.restoreLine(company.id, id);
  }

  @Get('bank-rules')
  @TenantScoped()
  listRules(@CurrentCompany() company: CompanyContext): Promise<BankRule[]> {
    return this.service.listRules(company.id);
  }

  @Post('bank-rules')
  @TenantScoped(...BANK_WRITE_ROLES)
  createRule(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(BankRuleInput)) body: BankRuleInput,
  ): Promise<BankRule> {
    return this.service.createRule(company.id, body);
  }

  @Put('bank-rules/:id')
  @TenantScoped(...BANK_WRITE_ROLES)
  updateRule(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(BankRuleInput)) body: BankRuleInput,
  ): Promise<BankRule> {
    return this.service.updateRule(company.id, id, body);
  }

  @Delete('bank-rules/:id')
  @HttpCode(204)
  @TenantScoped(...BANK_WRITE_ROLES)
  async deleteRule(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.service.deleteRule(company.id, id);
  }
}
