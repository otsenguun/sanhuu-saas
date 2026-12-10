import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { type CompaniesOverview, type CompanyOverviewRow, PRACTICE_MAX_COMPANIES } from '@sanhuu/shared';
import { sql } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { MembershipService } from '../../platform/companies/membership.service';
import { DashboardService } from './dashboard.service';
import { today } from './dashboard.domain';
import { mapLimit, overviewSubscription } from './overview.domain';

/** Жинхэнэ календарийн огноо (2026-02-31 → буруу) */
const isoDateOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
/** Нэгэн зэрэг боловсруулах компанийн тоо (DB pool-ыг шавхахгүйн тулд бага) */
export const OVERVIEW_CONCURRENCY = 4;
export const OVERVIEW_ROW_ERROR = 'Энэ компанийн үзүүлэлтийг тооцоолоход алдаа гарлаа';

/** Нягтлан оффисын самбар: хэрэглэгчийн БҮХ компанийн үзүүлэлт. Компани бүр өөрийн tenant transaction-д (RLS). */
@Injectable()
export class CompaniesOverviewService {
  private readonly logger = new Logger(CompaniesOverviewService.name);

  constructor(
    private readonly dbs: DbService,
    private readonly membership: MembershipService,
    private readonly dashboard: DashboardService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async overview(userId: string, dateInput?: string): Promise<CompaniesOverview> {
    const date = dateInput ?? today();
    if (!isoDateOk(date)) throw new BadRequestException(`Огноо буруу байна: ${date}`);
    const all = await this.membership.listCompanies(userId); // нэрээр эрэмбэлсэн
    const companies = all.slice(0, PRACTICE_MAX_COMPANIES);
    const rows = await mapLimit(companies, OVERVIEW_CONCURRENCY, (company) => this.row(company, date));
    return { date, rows, truncated: all.length > PRACTICE_MAX_COMPANIES };
  }

  private async row(company: CompanyOverviewRow['company'], date: string): Promise<CompanyOverviewRow> {
    try {
      const subscription = overviewSubscription(await this.subscriptions.getInfo(company.id));
      const metrics = await this.dbs.withTenant(company.id, async (tx) => {
        const m = await this.dashboard.metricsIn(tx, company.id, date);
        const p = await tx.execute<{ year: number; month: number }>(sql`
          select year, month from ledger.fiscal_periods
           where company_id = ${company.id} and status = 'closed'
           order by end_date desc limit 1`);
        const last = p.rows[0];
        return { ...m, lastClosedPeriod: last ? { year: Number(last.year), month: Number(last.month) } : null };
      });
      return { company, subscription, metrics, error: null };
    } catch (err) {
      this.logger.error(`Companies overview failed for company ${company.id}`, err instanceof Error ? err.stack : String(err));
      return { company, subscription: null, metrics: null, error: OVERVIEW_ROW_ERROR };
    }
  }
}
