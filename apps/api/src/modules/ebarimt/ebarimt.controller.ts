import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  type EbarimtSendDataResult,
  type EbarimtSettings,
  EbarimtSettingsInput,
  type EbarimtStatus,
  IssueReceiptInput,
  type Paginated,
  type Receipt,
  ReceiptQuery,
} from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../platform/auth/tenant';
import { EBARIMT_SETTINGS_ROLES, EBARIMT_WRITE_ROLES } from './ebarimt.constants';
import { ReceiptsService } from './receipts/receipts.service';
import { EbarimtSettingsService } from './settings/ebarimt-settings.service';

@Controller('ebarimt')
export class EbarimtController {
  constructor(
    private readonly settings: EbarimtSettingsService,
    private readonly receipts: ReceiptsService,
  ) {}

  @Get('settings')
  @TenantScoped()
  getSettings(@CurrentCompany() company: CompanyContext): Promise<EbarimtSettings> {
    return this.settings.get(company.id);
  }

  @Put('settings')
  @TenantScoped(...EBARIMT_SETTINGS_ROLES)
  putSettings(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe<EbarimtSettingsInput>(EbarimtSettingsInput)) body: EbarimtSettingsInput,
  ): Promise<EbarimtSettings> {
    return this.settings.update(company.id, body);
  }

  @Get('status')
  @TenantScoped()
  status(@CurrentCompany() company: CompanyContext): Promise<EbarimtStatus> {
    return this.receipts.status(company.id);
  }

  @Post('send-data')
  @HttpCode(200)
  @TenantScoped(...EBARIMT_WRITE_ROLES)
  sendData(@CurrentCompany() company: CompanyContext): Promise<EbarimtSendDataResult> {
    return this.receipts.sendData(company.id);
  }

  @Get('receipts')
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe<ReceiptQuery>(ReceiptQuery)) q: ReceiptQuery): Promise<Paginated<Receipt>> {
    return this.receipts.list(company.id, q);
  }

  @Post('receipts')
  @TenantScoped(...EBARIMT_WRITE_ROLES)
  issue(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe<IssueReceiptInput>(IssueReceiptInput)) body: IssueReceiptInput,
  ): Promise<Receipt> {
    return this.receipts.issue(company.id, user.id, body);
  }

  @Get('receipts/:id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<Receipt> {
    return this.receipts.get(company.id, id);
  }

  @Post('receipts/:id/return')
  @HttpCode(200)
  @TenantScoped(...EBARIMT_WRITE_ROLES)
  returnReceipt(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<Receipt> {
    return this.receipts.returnReceipt(company.id, id);
  }

  @Post('receipts/:id/retry')
  @HttpCode(200)
  @TenantScoped(...EBARIMT_WRITE_ROLES)
  retry(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<Receipt> {
    return this.receipts.retry(company.id, id);
  }
}
