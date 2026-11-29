import {
  applyDecorators,
  BadRequestException,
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
import { COMPANY_HEADER, type CompanyRole } from '@sanhuu/shared';
import type { Request } from 'express';
import { MembershipService } from '../companies/membership.service';
import { isUuid } from '../uuid';
import { TokenService } from './token.service';

/**
 * Бусад модулийн ашиглах ТОГТМОЛ interface (нэр, signature-ийг өөрчлөхгүй):
 *   @TenantScoped()                     — controller/method: нэвтэрсэн + X-Company-Id-ийн гишүүн
 *   @TenantScoped('owner','chief_accountant') — зөвхөн эдгээр эрхтэй
 *   @Authenticated()                    — зөвхөн нэвтэрсэн (компанигүй)
 *   @CurrentUser() user: AuthUser
 *   @CurrentCompany() company: CompanyContext
 *
 * AuthGuard:    `Authorization: Bearer <access JWT>` шалгаад req.user тохируулна (401).
 * CompanyGuard: `X-Company-Id` (uuid) + platform.company_users-аас гишүүнчлэл/эрх шалгаад
 *               req.company тохируулна (header байхгүй → 403, буруу uuid → 400, гишүүн биш → 403,
 *               ROLES_KEY-д заасан эрхгүй → 403).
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

/** Node request header-ийн нэрийг жижиг үсгээр хадгалдаг */
const COMPANY_HEADER_LC = COMPANY_HEADER.toLowerCase();

type TenantRequest = Request & { user?: AuthUser; company?: CompanyContext };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<TenantRequest>();
    const match = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException('Нэвтрэх шаардлагатай');
    req.user = await this.tokens.verifyAccess(match[1]);
    return true;
  }
}

@Injectable()
export class CompanyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly membership: MembershipService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<TenantRequest>();
    if (!req.user) throw new UnauthorizedException('Нэвтрэх шаардлагатай');

    const raw = req.headers[COMPANY_HEADER_LC];
    const companyId = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (!companyId) throw new ForbiddenException('X-Company-Id шаардлагатай');
    if (!isUuid(companyId)) throw new BadRequestException('X-Company-Id буруу байна');

    const role = await this.membership.findRole(req.user.id, companyId.toLowerCase());
    if (!role) throw new ForbiddenException('Энэ компанид хандах эрхгүй байна');

    const allowed = this.reflector.getAllAndOverride<CompanyRole[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (allowed?.length && !allowed.includes(role)) throw new ForbiddenException('Эрх хүрэлцэхгүй');
    req.company = { id: companyId.toLowerCase(), role } satisfies CompanyContext;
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
