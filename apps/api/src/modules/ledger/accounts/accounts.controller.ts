import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { type Account, CreateAccountInput, UpdateAccountInput } from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { LEDGER_WRITE_ROLES } from '../ledger.common';
import { AccountsService } from './accounts.service';

@Controller('ledger/accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext): Promise<Account[]> {
    return this.accounts.list(company.id);
  }

  @Post()
  @TenantScoped(...LEDGER_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(CreateAccountInput)) body: CreateAccountInput,
  ): Promise<Account> {
    return this.accounts.create(company.id, body);
  }

  @Patch(':id')
  @TenantScoped(...LEDGER_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(UpdateAccountInput)) body: UpdateAccountInput,
  ): Promise<Account> {
    return this.accounts.update(company.id, id, body);
  }
}
