import { applyDecorators, CanActivate, ExecutionContext, ForbiddenException, Injectable, UseGuards } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { users } from '../../db/schema/platform';
import { AuthGuard, type AuthUser } from './tenant';

export const ADMIN_REQUIRED = 'Платформын админ эрх шаардлагатай';
export const ADMIN_MFA_REQUIRED = 'Админ үйлдэлд 2FA заавал';

/**
 * Платформын админ: is_platform_admin = true БА 2FA идэвхтэй. Эрхийг ЯМАР Ч ХҮСЭЛТ бүрт DB-ээс шалгана
 * (JWT-д найдахгүй — эрх хураагдсан/идэвхгүй болсон хэрэглэгч шууд хаагдана). Админ биш бол
 * аль ч endpoint-д ижил 403 (endpoint-ийн оршихуйг ялгаж илчлэхгүй).
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly dbs: DbService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (!req.user) throw new ForbiddenException(ADMIN_REQUIRED);
    const [row] = await this.dbs.db
      .select({ admin: users.isPlatformAdmin, active: users.isActive, mfa: users.totpEnabledAt })
      .from(users)
      .where(eq(users.id, req.user.id))
      .limit(1);
    if (!row || !row.active || !row.admin) throw new ForbiddenException(ADMIN_REQUIRED);
    if (!row.mfa) throw new ForbiddenException(ADMIN_MFA_REQUIRED);
    return true;
  }
}

/** Controller/method: нэвтэрсэн + платформын админ + 2FA */
export const PlatformAdmin = () => applyDecorators(UseGuards(AuthGuard, PlatformAdminGuard));
