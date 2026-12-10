import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  RecurringDueQuery,
  type RecurringDueItem,
  type RecurringEntry,
  type RecurringEntryDetail,
  RecurringEntryInput,
  RecurringGenerateInput,
  type RecurringGenerateResult,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { LEDGER_WRITE_ROLES } from '../ledger.common';
import { RecurringService } from './recurring.service';

@Controller('ledger/recurring-entries')
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext, @Query('includeInactive') includeInactive?: string): Promise<RecurringEntry[]> {
    return this.recurring.list(company.id, includeInactive !== undefined && includeInactive !== 'false' && includeInactive !== '0');
  }

  // 'due' ба 'generate' нь ':id'-аас өмнө зарлагдсан байх ёстой
  @Get('due')
  @TenantScoped()
  due(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe(RecurringDueQuery)) q: RecurringDueQuery): Promise<RecurringDueItem[]> {
    return this.recurring.due(company.id, q.asOf);
  }

  @Post('generate')
  @HttpCode(200)
  @TenantScoped(...LEDGER_WRITE_ROLES)
  generate(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(RecurringGenerateInput)) body: RecurringGenerateInput,
  ): Promise<RecurringGenerateResult> {
    return this.recurring.generate(company.id, user.id, body);
  }

  @Post()
  @TenantScoped(...LEDGER_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(RecurringEntryInput)) body: RecurringEntryInput,
  ): Promise<RecurringEntry> {
    return this.recurring.create(company.id, user.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<RecurringEntryDetail> {
    return this.recurring.get(company.id, id);
  }

  @Put(':id')
  @TenantScoped(...LEDGER_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(RecurringEntryInput)) body: RecurringEntryInput,
  ): Promise<RecurringEntry> {
    return this.recurring.update(company.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @TenantScoped(...LEDGER_WRITE_ROLES)
  async remove(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.recurring.remove(company.id, id);
  }
}
