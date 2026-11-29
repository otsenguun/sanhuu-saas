import {
  applyDecorators,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { CompanyRole } from '@sanhuu/shared';

/**
 * Бусад модулийн ашиглах ТОГТМОЛ interface (нэр, signature-ийг өөрчлөхгүй):
 *   @TenantScoped()                     — controller/method: нэвтэрсэн + X-Company-Id-ийн гишүүн
 *   @TenantScoped('owner','chief_accountant') — зөвхөн эдгээр эрхтэй
 *   @Authenticated()                    — зөвхөн нэвтэрсэн (компанигүй)
 *   @CurrentUser() user: AuthUser
 *   @CurrentCompany() company: CompanyContext
 *
 * TODO(platform агент): доорх guard-уудын DEV STUB-ийг жинхэнэ JWT шалгалт,
 * company_users-аас гишүүнчлэл/эрх шалгах логикоор солих.
 */
export interface AuthUser {
  id: string;
  email: string;
}
export interface CompanyContext {
  id: string;
  role: CompanyRole;
}

export const ROLES_KEY = 'tenant_roles';

@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    // DEV STUB
    const id = req.header('x-dev-user-id');
    if (!id) throw new UnauthorizedException();
    req.user = { id, email: 'dev@local' } satisfies AuthUser;
    return true;
  }
}

@Injectable()
export class CompanyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const companyId = req.header('x-company-id');
    if (!companyId) throw new ForbiddenException('X-Company-Id шаардлагатай');
    // DEV STUB: гишүүнчлэл шалгахгүй, owner гэж үзнэ
    const role: CompanyRole = 'owner';
    const allowed = this.reflector.getAllAndOverride<CompanyRole[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (allowed?.length && !allowed.includes(role)) throw new ForbiddenException('Эрх хүрэлцэхгүй');
    req.company = { id: companyId, role } satisfies CompanyContext;
    return true;
  }
}

export const Authenticated = () => UseGuards(AuthGuard);
export const TenantScoped = (...roles: CompanyRole[]) =>
  applyDecorators(SetMetadata(ROLES_KEY, roles), UseGuards(AuthGuard, CompanyGuard));

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
export const CurrentCompany = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): CompanyContext => ctx.switchToHttp().getRequest().company,
);
