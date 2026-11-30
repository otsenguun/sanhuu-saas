import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  CreateInvitationInput,
  type CreatedInvitation,
  type MemberDto,
  type MembersOverview,
  UpdateMemberInput,
} from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../auth/tenant';
import { MembersService } from './members.service';

/** /api/members/* — X-Company-Id шаардлагатай */
@Controller('members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @TenantScoped('owner', 'chief_accountant')
  overview(@CurrentCompany() company: CompanyContext): Promise<MembersOverview> {
    return this.members.overview(company.id);
  }

  @Post('invitations')
  @TenantScoped('owner')
  invite(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe<CreateInvitationInput>(CreateInvitationInput)) body: CreateInvitationInput,
  ): Promise<CreatedInvitation> {
    return this.members.invite(company.id, user, body);
  }

  @Delete('invitations/:id')
  @HttpCode(204)
  @TenantScoped('owner')
  revoke(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.members.revokeInvitation(company.id, id);
  }

  @Patch(':userId')
  @TenantScoped('owner')
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe<UpdateMemberInput>(UpdateMemberInput)) body: UpdateMemberInput,
  ): Promise<MemberDto> {
    return this.members.updateRole(company.id, userId, body.role);
  }

  /** Owner хэнийг ч хасна; бусад гишүүн зөвхөн өөрийгөө (гарах) */
  @Delete(':userId')
  @HttpCode(204)
  @TenantScoped()
  remove(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    return this.members.removeMember(company.id, { id: user.id, role: company.role }, userId);
  }
}
