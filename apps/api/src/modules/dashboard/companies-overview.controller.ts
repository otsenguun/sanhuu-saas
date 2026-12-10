import { Controller, Get, Query } from '@nestjs/common';
import { type CompaniesOverview, CompaniesOverviewQuery } from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { Authenticated, type AuthUser, CurrentUser } from '../../platform/auth/tenant';
import { CompaniesOverviewService } from './companies-overview.service';

/**
 * GET /api/companies/overview — X-Company-Id шаардлагагүй.
 * АНХААР: platform-ын `GET /api/companies/:id`-тэй зөрчилдөхгүй байхын тулд энэ controller `:id`-ээс ӨМНӨ бүртгэгдэх ёстой
 * (AppModule-д PracticeModule нь PlatformModule-аас өмнө). test/practice e2e үүнийг батална.
 */
@Controller('companies')
export class CompaniesOverviewController {
  constructor(private readonly overview: CompaniesOverviewService) {}

  @Get('overview')
  @Authenticated()
  get(@CurrentUser() user: AuthUser, @Query(new ZodPipe(CompaniesOverviewQuery)) q: CompaniesOverviewQuery): Promise<CompaniesOverview> {
    return this.overview.overview(user.id, q.date);
  }
}
