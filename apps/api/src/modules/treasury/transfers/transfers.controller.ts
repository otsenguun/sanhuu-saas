import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { type JournalEntry, ReverseTransferInput, TransferInput } from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { TREASURY_WRITE_ROLES } from '../treasury.common';
import { TransfersService } from './transfers.service';

@Controller('treasury/transfers')
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}

  @Post()
  @TenantScoped(...TREASURY_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(TransferInput)) body: TransferInput,
  ): Promise<JournalEntry> {
    return this.transfers.transfer(company.id, user.id, body);
  }

  @Post(':entryId/reverse')
  @TenantScoped(...TREASURY_WRITE_ROLES)
  reverse(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body(new ZodPipe(ReverseTransferInput)) body: ReverseTransferInput,
  ): Promise<JournalEntry> {
    return this.transfers.reverse(company.id, user.id, entryId, body);
  }
}
