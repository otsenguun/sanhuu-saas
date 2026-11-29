import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { COMPANY_HEADER, SUBSCRIPTION_READ_ONLY_MESSAGE } from '@sanhuu/shared';
import type { Request } from 'express';
import { CompanyGuard, ROLES_KEY } from '../../platform/auth/tenant';
import { TokenService } from '../../platform/auth/token.service';
import { MembershipService } from '../../platform/companies/membership.service';
import { isUuid } from '../../platform/uuid';
import { SubscriptionsService } from './subscriptions.service';

export const SKIP_SUBSCRIPTION_CHECK = 'billing_skip_subscription_check';
/** Захиалга дууссан ч ажиллах ёстой endpoint (billing өөрөө — төлбөр төлөх) */
export const SkipSubscriptionCheck = () => SetMetadata(SKIP_SUBSCRIPTION_CHECK, true);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const COMPANY_HEADER_LC = COMPANY_HEADER.toLowerCase();
type RouteTargets = [ReturnType<ExecutionContext['getHandler']>, ReturnType<ExecutionContext['getClass']>];

/**
 * Глобал guard (APP_GUARD, BillingModule): `read_only`/`cancelled` компанийн tenant бичих хүсэлтийг 402-оор хаана.
 *
 * - Зөвхөн GET/HEAD/OPTIONS-оос бусад method, X-Company-Id header-тэй, tenant route (`@TenantScoped` —
 *   CompanyGuard-тай) дээр шалгана. Auth/компани үүсгэх зэрэг tenant бус route-д нөлөөлөхгүй.
 * - `@SkipSubscriptionCheck()` (billing controller) — read_only компани төлбөрөө төлж чадна.
 * - Захиалгагүй компани → зөвшөөрнө (billing-ээс өмнө үүссэн / бусад модулийн тестүүд).
 * - Глобал guard route-ийн AuthGuard/CompanyGuard-аас ӨМНӨ ажилладаг тул `req.company`-д найдахгүй, header-ийг
 *   өөрөө уншина. Хориглох үед л хүсэлт гаргагч нь нэвтэрсэн гишүүн эсэхийг шалгана — эс бөгөөс route-ийн
 *   guard 401/403-аа буцаана (гишүүн бус хүнд захиалгын төлөв ил гарахгүй).
 * - Billing DB алдаа гарвал хаахгүй (fail-open + error log) — billing-ийн доголдол нягтлан бодох ажлыг зогсоохгүй.
 */
@Injectable()
export class SubscriptionWriteGuard implements CanActivate {
  private readonly logger = new Logger(SubscriptionWriteGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly subscriptions: SubscriptionsService,
    @Optional() private readonly tokens?: TokenService,
    @Optional() private readonly membership?: MembershipService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) return true;

    const targets: RouteTargets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_SUBSCRIPTION_CHECK, targets)) return true;
    if (!this.isTenantRoute(targets)) return true;

    const raw = req.headers[COMPANY_HEADER_LC];
    const companyId = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
    if (!companyId || !isUuid(companyId)) return true; // CompanyGuard 400/403 буцаана

    let allowed: boolean;
    try {
      ({ allowed } = await this.subscriptions.writeAccess(companyId));
    } catch (err) {
      this.logger.error(`Subscription check failed for company ${companyId}; allowing`, (err as Error)?.stack);
      return true;
    }
    if (allowed) return true;
    if (!(await this.isAuthenticatedMember(req, companyId))) return true;

    throw new HttpException(
      { statusCode: HttpStatus.PAYMENT_REQUIRED, message: SUBSCRIPTION_READ_ONLY_MESSAGE, error: 'Payment Required' },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  /** `@TenantScoped()` ROLES_KEY metadata-г (хоосон массив ч) үргэлж тавьдаг; эсвэл CompanyGuard шууд хэрэглэсэн */
  private isTenantRoute(targets: RouteTargets): boolean {
    if (this.reflector.getAllAndOverride<unknown>(ROLES_KEY, targets) !== undefined) return true;
    const guards = this.reflector.getAllAndMerge<unknown[]>(GUARDS_METADATA, targets) ?? [];
    return guards.includes(CompanyGuard);
  }

  private async isAuthenticatedMember(req: Request, companyId: string): Promise<boolean> {
    if (!this.tokens || !this.membership) return true; // platform байхгүй орчин — шалгах боломжгүй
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
