import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  type JournalEntry,
  JournalEntryInput,
  JournalEntryQuery,
  type JournalEntrySummary,
  type Paginated,
  ReverseInput,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { LEDGER_WRITE_ROLES } from '../ledger.common';
import { JournalService } from './journal.service';

@Controller('ledger/journal-entries')
export class JournalController {
  constructor(private readonly journal: JournalService) {}

  @Get()
  @TenantScoped()
  list(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(JournalEntryQuery)) q: JournalEntryQuery,
  ): Promise<Paginated<JournalEntrySummary>> {
    return this.journal.list(company.id, q);
  }

  @Post()
  @TenantScoped(...LEDGER_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(JournalEntryInput)) body: JournalEntryInput,
  ): Promise<JournalEntry> {
    return this.journal.createDraft(company.id, user.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<JournalEntry> {
    return this.journal.get(company.id, id);
  }

  @Put(':id')
  @TenantScoped(...LEDGER_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(JournalEntryInput)) body: JournalEntryInput,
  ): Promise<JournalEntry> {
    return this.journal.updateDraft(company.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @TenantScoped(...LEDGER_WRITE_ROLES)
  async remove(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.journal.deleteDraft(company.id, id);
  }

  @Post(':id/post')
  @HttpCode(200)
  @TenantScoped(...LEDGER_WRITE_ROLES)
  post(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<JournalEntry> {
    return this.journal.post(company.id, id, user.id);
  }

  @Post(':id/reverse')
  @HttpCode(200)
  @TenantScoped(...LEDGER_WRITE_ROLES)
  reverse(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(ReverseInput)) body: ReverseInput,
  ): Promise<JournalEntry> {
    return this.journal.reverse(company.id, id, user.id, body);
  }
}
