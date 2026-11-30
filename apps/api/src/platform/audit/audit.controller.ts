import { Controller, Get, Query } from '@nestjs/common';
import { AuditLogQuery, type AuditEntry, type Paginated } from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../auth/tenant';
import { AuditQueryService } from './audit-query.service';

/** GET /api/audit-log — owner, chief_accountant */
@Controller('audit-log')
export class AuditController {
  constructor(private readonly query: AuditQueryService) {}

  @Get()
  @TenantScoped('owner', 'chief_accountant')
  list(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe<AuditLogQuery>(AuditLogQuery)) q: AuditLogQuery,
  ): Promise<Paginated<AuditEntry>> {
    return this.query.list(company.id, q);
  }
}
