import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { RefreshTokenService } from './auth/refresh-token.service';
import { AuthGuard, CompanyGuard } from './auth/tenant';
import { TokenService } from './auth/token.service';
import { CompaniesController } from './companies/companies.controller';
import { CompaniesService } from './companies/companies.service';
import { MembershipService } from './companies/membership.service';
import { accessTokenSecret, accessTokenTtl } from './platform.config';

/**
 * Эзэмшигч: platform агент. Auth, companies, membership, RLS setup.
 * Global: AuthGuard/CompanyGuard (+ тэдгээрийн хамаарал TokenService, MembershipService)-ийг
 * бусад модуль import хийлгүйгээр `@TenantScoped()` / `@Authenticated()`-аар ашиглана.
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
  controllers: [AuthController, CompaniesController],
  providers: [
    AuthGuard,
    CompanyGuard,
    TokenService,
    MembershipService,
    RefreshTokenService,
    AuthService,
    CompaniesService,
  ],
  exports: [AuthGuard, CompanyGuard, TokenService, MembershipService],
})
export class PlatformModule {}
