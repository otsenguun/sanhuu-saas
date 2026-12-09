import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { type BillingModuleCode, COMPANY_HEADER } from '@sanhuu/shared';
import type { Request } from 'express';
import { REQUIRES_MODULE_KEY } from '../../common/requires-module';
import { CompanyGuard, ROLES_KEY } from '../../platform/auth/tenant';
import { TokenService } from '../../platform/auth/token.service';
import { MembershipService } from '../../platform/companies/membership.service';
import { isUuid } from '../../platform/uuid';
import { EntitlementService, moduleNotInPlanError } from './entitlement.service';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const COMPANY_HEADER_LC = COMPANY_HEADER.toLowerCase();
type RouteTargets = [ReturnType<ExecutionContext['getHandler']>, ReturnType<ExecutionContext['getClass']>];

/**
 * Глобал guard (APP_GUARD, BillingModule): `@RequiresModule(code)`-тай controller-ийн tenant бичих хүсэлтийг
 * багцад модуль ороогүй бол 403 MODULE_NOT_IN_PLAN-оор хаана. SubscriptionWriteGuard-ийн дараа ажиллана
 * (read_only → 402 эхэлж).
 *
 * - GET/HEAD/OPTIONS болон tenant бус route-д нөлөөлөхгүй. Захиалгагүй компани → зөвшөөрнө.
 * - Route-ийн guard-аас ӨМНӨ ажилладаг тул X-Company-Id header-ийг өөрөө уншиж, хориглохын өмнө хүсэлт гаргагч
 *   нэвтэрсэн гишүүн эсэхийг шалгана (гишүүн бус хүнд багцын мэдээлэл ил гарахгүй).
 * - Billing DB алдаа → хаахгүй (fail-open + error log). Хүсэлт тутамд нэг л удаа DB-д хандана (cache).
 */
@Injectable()
export class ModuleEntitlementGuard implements CanActivate {
  private readonly logger = new Logger(ModuleEntitlementGuard.name);
  private readonly cache = new WeakMap<Request, Promise<string[] | null>>();

  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementService,
    @Optional() private readonly tokens?: TokenService,
    @Optional() private readonly membership?: MembershipService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) return true;

    const targets: RouteTargets = [ctx.getHandler(), ctx.getClass()];
    const code = this.reflector.getAllAndOverride<BillingModuleCode | undefined>(REQUIRES_MODULE_KEY, targets);
    if (!code || !this.isTenantRoute(targets)) return true;

    const raw = req.headers[COMPANY_HEADER_LC];
    const companyId = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
    if (!companyId || !isUuid(companyId)) return true; // CompanyGuard 400/403 буцаана

    let modules: string[] | null;
    try {
      let p = this.cache.get(req);
      if (!p) {
        p = this.entitlements.modulesOf(companyId);
        this.cache.set(req, p);
      }
      modules = await p;
    } catch (err) {
      this.logger.error(`Module entitlement check failed for company ${companyId}; allowing`, (err as Error)?.stack);
      return true;
    }
    if (modules === null || modules.includes(code)) return true;
    if (!(await this.isAuthenticatedMember(req, companyId))) return true;
    throw moduleNotInPlanError(code);
  }

  private isTenantRoute(targets: RouteTargets): boolean {
    if (this.reflector.getAllAndOverride<unknown>(ROLES_KEY, targets) !== undefined) return true;
    const guards = this.reflector.getAllAndMerge<unknown[]>(GUARDS_METADATA, targets) ?? [];
    return guards.includes(CompanyGuard);
  }

  private async isAuthenticatedMember(req: Request, companyId: string): Promise<boolean> {
    if (!this.tokens || !this.membership) return true;
    const match = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? '');
    if (!match) return false;
    try {
      const user = await this.tokens.verifyAccess(match[1]);
      return (await this.membership.findRole(user.id, companyId)) !== null;
    } catch {
      return false;
    }
  }
}
