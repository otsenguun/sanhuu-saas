import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import {
  MfaCodeInput,
  MfaDisableInput,
  type MfaRecoveryCodes,
  type MfaSetup,
  type MfaStatus,
} from '@sanhuu/shared';
import type { Request } from 'express';
import { ZodPipe } from '../../common/zod.pipe';
import { AuditService } from '../audit/audit.service';
import { MfaService } from './mfa.service';
import { Authenticated, CurrentUser, type AuthUser } from './tenant';

@Controller('auth/mfa')
@Authenticated()
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Get()
  status(@CurrentUser() user: AuthUser): Promise<MfaStatus> {
    return this.mfa.status(user.id);
  }

  @Post('setup')
  @HttpCode(200)
  setup(@CurrentUser() user: AuthUser): Promise<MfaSetup> {
    return this.mfa.setup(user.id);
  }

  @Post('enable')
  @HttpCode(200)
  enable(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(MfaCodeInput)) body: MfaCodeInput,
    @Req() req: Request,
  ): Promise<MfaRecoveryCodes> {
    return this.mfa.enable(user.id, body.code, AuditService.requestInfo(req));
  }

  @Post('disable')
  @HttpCode(204)
  async disable(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(MfaDisableInput)) body: MfaDisableInput,
    @Req() req: Request,
  ): Promise<void> {
    await this.mfa.disable(user.id, body, AuditService.requestInfo(req));
  }

  @Post('recovery-codes')
  @HttpCode(200)
  recoveryCodes(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(MfaCodeInput)) body: MfaCodeInput,
    @Req() req: Request,
  ): Promise<MfaRecoveryCodes> {
    return this.mfa.regenerateRecoveryCodes(user.id, body.code, AuditService.requestInfo(req));
  }
}
