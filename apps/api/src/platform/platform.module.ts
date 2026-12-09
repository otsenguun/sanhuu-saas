import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuditController } from './audit/audit.controller';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AuditQueryService } from './audit/audit-query.service';
import { AuditService } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { AuthThrottleService } from './auth/auth-throttle.service';
import { PasswordService } from './auth/password.service';
import { AuthService } from './auth/auth.service';
import { MfaController } from './auth/mfa.controller';
import { MfaService } from './auth/mfa.service';
import { RefreshTokenService } from './auth/refresh-token.service';
import { PlatformAdminGuard } from './auth/platform-admin.guard';
import { AuthGuard, CompanyGuard } from './auth/tenant';
import { TokenService } from './auth/token.service';
import { CompaniesController } from './companies/companies.controller';
import { CompaniesService } from './companies/companies.service';
import { MembershipService } from './companies/membership.service';
import { InvitationsController } from './members/invitations.controller';
import { MembersController } from './members/members.controller';
import { MembersService } from './members/members.service';
import { MAIL_TRANSPORT, createMailTransport } from './mail/mail.transport';
import { MailService } from './mail/mail.service';
import { accessTokenSecret, accessTokenTtl } from './platform.config';

/**
 * Эзэмшигч: platform агент. Auth (+2FA), companies, membership, members/invitations, audit, RLS setup.
 * Global: AuthGuard/CompanyGuard (+ тэдгээрийн хамаарал TokenService, MembershipService), AuditService-ийг
 * бусад модуль import хийлгүйгээр ашиглана.
 * AuditInterceptor app-wide (APP_INTERCEPTOR): компанийн хүрээний амжилттай mutating хүсэлтийг бичнэ.
 * Шаардлага: DbModule болон EventEmitterModule.forRoot() app-д бүртгэгдсэн байх.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: accessTokenSecret(),
        signOptions: { expiresIn: accessTokenTtl(), algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController, MfaController, CompaniesController, MembersController, InvitationsController, AuditController],
  providers: [
    AuthGuard,
    CompanyGuard,
    PlatformAdminGuard,
    TokenService,
    MembershipService,
    RefreshTokenService,
    AuthService,
    CompaniesService,
    AuditService,
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    // --- members/audit агент (шинэ provider-оо зөвхөн энд нэмнэ) ---
    MembersService,
    AuditQueryService,
    // --- mfa агент (шинэ provider-оо зөвхөн энд нэмнэ) ---
    MfaService,
    AuthThrottleService,
    // --- mail / нууц үг ---
    { provide: MAIL_TRANSPORT, useFactory: createMailTransport },
    MailService,
    PasswordService,
  ],
  exports: [AuthGuard, CompanyGuard, PlatformAdminGuard, TokenService, MembershipService, AuditService, MailService],
})
export class PlatformModule {}
