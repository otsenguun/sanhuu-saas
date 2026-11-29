import { ForbiddenException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { CompanySummary, CreateCompanyInput } from '@sanhuu/shared';
import { DbService } from '../../db/db.service';
import { companies, companyUsers } from '../../db/schema/platform';
import { COMPANY_CREATED, type CompanyCreatedEvent } from '../../common/events';
import { MembershipService } from './membership.service';

export const NOT_A_MEMBER = 'Энэ компанид хандах эрхгүй байна';

@Injectable()
export class CompaniesService {
  private readonly logger = new Logger(CompaniesService.name);

  constructor(
    private readonly dbs: DbService,
    private readonly membership: MembershipService,
    private readonly events: EventEmitter2,
  ) {}

  list(userId: string): Promise<CompanySummary[]> {
    return this.membership.listCompanies(userId);
  }

  async get(userId: string, companyId: string): Promise<CompanySummary> {
    const company = await this.membership.getCompany(userId, companyId);
    if (!company) throw new ForbiddenException(NOT_A_MEMBER);
    return company;
  }

  /**
   * Компани + owner гишүүнчлэлийг нэг transaction-д үүсгэнэ. Commit хийсний дараа
   * `company.created` event-ийг emitAsync-аар гаргаж listener-уудыг (ledger: дансны төлөвлөгөө,
   * тайлант үе) дуустал хүлээнэ. Listener алдаа шидвэл log хийж 500 буцаана.
   */
  async create(userId: string, input: CreateCompanyInput): Promise<CompanySummary> {
    const company = await this.dbs.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(companies)
        .values({
          name: input.name.trim(),
          registrationNumber: input.registrationNumber,
          isVatPayer: input.isVatPayer,
          fiscalYearStartMonth: input.fiscalYearStartMonth,
        })
        .returning();
      await tx.insert(companyUsers).values({ companyId: created.id, userId, role: 'owner' });
      return created;
    });

    const event: CompanyCreatedEvent = {
      companyId: company.id,
      createdByUserId: userId,
      startYear: input.startYear,
      fiscalYearStartMonth: company.fiscalYearStartMonth,
    };
    try {
      await this.events.emitAsync(COMPANY_CREATED, event);
    } catch (err) {
      this.logger.error(
        `${COMPANY_CREATED} listener failed for company ${company.id}`,
        err instanceof Error ? err.stack : String(err),
      );
      throw new InternalServerErrorException(
        'Компани үүссэн боловч анхны тохиргоог (дансны төлөвлөгөө, тайлант үе) хийхэд алдаа гарлаа',
      );
    }

    return {
      id: company.id,
      name: company.name,
      registrationNumber: company.registrationNumber,
      isVatPayer: company.isVatPayer,
      role: 'owner',
    };
  }
}
