import { Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { CompanyRole, CompanySummary } from '@sanhuu/shared';
import { DbService } from '../../db/db.service';
import { companies, companyUsers } from '../../db/schema/platform';

/** Хэрэглэгч ↔ компанийн гишүүнчлэл. Platform хүснэгтүүд RLS-гүй тул шууд `db`-ээр уншина. */
@Injectable()
export class MembershipService {
  constructor(private readonly dbs: DbService) {}

  async findRole(userId: string, companyId: string): Promise<CompanyRole | null> {
    const [row] = await this.dbs.db
      .select({ role: companyUsers.role })
      .from(companyUsers)
      .where(and(eq(companyUsers.userId, userId), eq(companyUsers.companyId, companyId)))
      .limit(1);
    return row?.role ?? null;
  }

  listCompanies(userId: string): Promise<CompanySummary[]> {
    return this.summaryQuery()
      .where(eq(companyUsers.userId, userId))
      .orderBy(asc(companies.name), asc(companies.createdAt));
  }

  async getCompany(userId: string, companyId: string): Promise<CompanySummary | null> {
    const [row] = await this.summaryQuery()
      .where(and(eq(companyUsers.userId, userId), eq(companyUsers.companyId, companyId)))
      .limit(1);
    return row ?? null;
  }

  private summaryQuery() {
    return this.dbs.db
      .select({
        id: companies.id,
        name: companies.name,
        registrationNumber: companies.registrationNumber,
        isVatPayer: companies.isVatPayer,
        role: companyUsers.role,
      })
      .from(companyUsers)
      .innerJoin(companies, eq(companies.id, companyUsers.companyId))
      .$dynamic();
  }
}
