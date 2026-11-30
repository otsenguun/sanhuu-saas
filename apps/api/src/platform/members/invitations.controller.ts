import { Controller, Get, Param, Post } from '@nestjs/common';
import type { CompanySummary, InvitationPreview } from '@sanhuu/shared';
import { type AuthUser, Authenticated, CurrentUser } from '../auth/tenant';
import { MembersService } from './members.service';

/** /api/invitations/:token — X-Company-Id шаардлагагүй, зөвхөн нэвтэрсэн */
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly members: MembersService) {}

  @Get(':token')
  @Authenticated()
  preview(@Param('token') token: string, @CurrentUser() user: AuthUser): Promise<InvitationPreview> {
    return this.members.preview(token, user.email);
  }

  @Post(':token/accept')
  @Authenticated()
  accept(@Param('token') token: string, @CurrentUser() user: AuthUser): Promise<CompanySummary> {
    return this.members.accept(token, user);
  }
}
