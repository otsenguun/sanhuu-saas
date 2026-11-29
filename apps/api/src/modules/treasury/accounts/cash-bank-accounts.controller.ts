import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  type CashBankAccount,
  type CashBook,
  CreateCashBankAccountInput,
  DateRangeQuery,
  UpdateCashBankAccountInput,
} from '@sanhuu/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { TREASURY_WRITE_ROLES } from '../treasury.common';
import { CashBankAccountsService } from './cash-bank-accounts.service';

@Controller('treasury/accounts')
export class CashBankAccountsController {
  constructor(private readonly service: CashBankAccountsService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext): Promise<CashBankAccount[]> {
    return this.service.list(company.id);
  }

  @Post()
  @TenantScoped(...TREASURY_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(CreateCashBankAccountInput)) body: CreateCashBankAccountInput,
  ): Promise<CashBankAccount> {
    return this.service.create(company.id, body);
  }

  @Patch(':id')
  @TenantScoped(...TREASURY_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(UpdateCashBankAccountInput)) body: UpdateCashBankAccountInput,
  ): Promise<CashBankAccount> {
    return this.service.update(company.id, id, body);
  }

  /** Кассын / харилцахын дэвтэр */
  @Get(':id/book')
  @TenantScoped()
  book(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(DateRangeQuery)) q: z.infer<typeof DateRangeQuery>,
  ): Promise<CashBook> {
    return this.service.book(company.id, id, q.from, q.to);
  }
}
