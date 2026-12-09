import { Controller, Get, Query } from '@nestjs/common';
import { type DashboardData, DashboardQuery } from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../platform/auth/tenant';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Query(new ZodPipe(DashboardQuery)) q: DashboardQuery): Promise<DashboardData> {
    return this.dashboard.get(company.id, q.date);
  }
}
