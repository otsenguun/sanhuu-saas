import { Body, Controller, Get, Put } from '@nestjs/common';
import { type OpeningBalances, OpeningBalancesInput } from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { STATEMENTS_SETUP_ROLES } from '../statements.common';
import { OpeningBalancesService } from './opening-balances.service';

@Controller('statements/opening-balances')
export class OpeningBalancesController {
  constructor(private readonly opening: OpeningBalancesService) {}

  @Get()
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext): Promise<OpeningBalances> {
    return this.opening.get(company.id);
  }

  /** Эхний үлдэгдлийг бүхэлд нь солино (сторно + шинэ бичилт) */
  @Put()
  @TenantScoped(...STATEMENTS_SETUP_ROLES)
  replace(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(OpeningBalancesInput)) body: OpeningBalancesInput,
  ): Promise<OpeningBalances> {
    return this.opening.replace(company.id, user.id, body);
  }
}
