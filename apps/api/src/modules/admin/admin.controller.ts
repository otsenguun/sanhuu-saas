import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  AdminChangePlanInput,
  type AdminCompanyDetail,
  AdminCompanyQuery,
  type AdminCompanyRow,
  AdminExtendInput,
  AdminManualPaymentInput,
  type AdminOverview,
  AdminUserQuery,
  type AdminUserRow,
} from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { PlatformAdmin } from '../../platform/auth/platform-admin.guard';
import { type AuthUser, CurrentUser } from '../../platform/auth/tenant';
import { SkipSubscriptionCheck } from '../billing/subscription-write.guard';
import { AdminService, type Paged } from './admin.service';

const idPipe = new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException('Дугаар (id) буруу байна') });

/** Endpoint-уудын тайлбар: packages/shared/src/contracts/admin.ts */
@Controller('admin')
@PlatformAdmin()
@SkipSubscriptionCheck()
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview(): Promise<AdminOverview> {
    return this.admin.overview();
  }

  @Get('companies')
  companies(@Query(new ZodPipe(AdminCompanyQuery)) q: AdminCompanyQuery): Promise<Paged<AdminCompanyRow>> {
    return this.admin.listCompanies(q);
  }

  @Get('companies/:id')
  company(@Param('id', idPipe) id: string): Promise<AdminCompanyDetail> {
    return this.admin.companyDetail(id);
  }

  @Post('companies/:id/extend')
  @HttpCode(200)
  extend(@Param('id', idPipe) id: string, @Body(new ZodPipe(AdminExtendInput)) body: AdminExtendInput, @CurrentUser() u: AuthUser) {
    return this.admin.extend(id, body, u.id);
  }

  @Post('companies/:id/plan')
  @HttpCode(200)
  changePlan(@Param('id', idPipe) id: string, @Body(new ZodPipe(AdminChangePlanInput)) body: AdminChangePlanInput, @CurrentUser() u: AuthUser) {
    return this.admin.changePlan(id, body, u.id);
  }

  @Post('companies/:id/manual-payment')
  @HttpCode(200)
  manualPayment(
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(AdminManualPaymentInput)) body: AdminManualPaymentInput,
    @CurrentUser() u: AuthUser,
  ) {
    return this.admin.manualPayment(id, body, u.id);
  }

  @Get('users')
  users(@Query(new ZodPipe(AdminUserQuery)) q: AdminUserQuery): Promise<Paged<AdminUserRow>> {
    return this.admin.listUsers(q);
  }

  @Post('users/:id/deactivate')
  @HttpCode(200)
  deactivate(@Param('id', idPipe) id: string, @CurrentUser() u: AuthUser): Promise<AdminUserRow> {
    return this.admin.deactivateUser(id, u.id);
  }

  @Post('users/:id/activate')
  @HttpCode(200)
  activate(@Param('id', idPipe) id: string, @CurrentUser() u: AuthUser): Promise<AdminUserRow> {
    return this.admin.activateUser(id, u.id);
  }

  @Post('users/:id/reset-mfa')
  @HttpCode(200)
  resetMfa(@Param('id', idPipe) id: string, @CurrentUser() u: AuthUser): Promise<AdminUserRow> {
    return this.admin.resetMfa(id, u.id);
  }
}

