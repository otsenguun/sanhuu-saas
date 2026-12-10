import { z } from 'zod';
import { isoDate, moneyString } from './common';
import { CompanySummary } from './company';
import { SubscriptionStatus } from './billing';
import { DashboardTasks } from './dashboard';

/**
 * Нягтлан оффисын самбар — олон компанийг нэг дор (Iteration 20). Эзэмшигч: dashboard модуль.
 *
 *   GET /api/companies/overview?date=YYYY-MM-DD -> CompaniesOverview
 *       Bearer л шаардана (X-Company-Id ҮГҮЙ). Хэрэглэгчийн идэвхтэй гишүүнчлэлтэй БҮХ компани (нэрээр эрэмбэлсэн,
 *       хамгийн ихдээ PRACTICE_MAX_COMPANIES). date анхдагч = өнөөдөр (Улаанбаатар). Компани бүрийн тооцоо
 *       ТУХАЙН компанийн tenant transaction-д (RLS) — хэрэглэгч гишүүн биш компанийг хэзээ ч уншихгүй.
 *       Үзүүлэлтүүд /api/dashboard-тай ИЖИЛ тодорхойлолттой (cash.total, receivable, payable, pnl.month.profit, tasks)
 *       — дахин бичихгүй, dashboard-ийн тооцоог хуваалцана (trend, topCustomers-ийг тооцохгүй).
 *       Нэг компанийн тооцоо алдаа шидвэл бүх хариуг унагахгүй: тухайн мөрөнд metrics=null, error=мессеж.
 *       Захиалга нь read_only/cancelled компанийн үзүүлэлтийг мөн харуулна (унших эрх нээлттэй).
 *
 *   lastClosedPeriod: хамгийн сүүлд ХААГДСАН тайлант үе (огноогоор хамгийн сүүлийн), байхгүй бол null.
 */

export const PRACTICE_MAX_COMPANIES = 200;

export const CompaniesOverviewQuery = z.object({ date: isoDate.optional() });
export type CompaniesOverviewQuery = z.infer<typeof CompaniesOverviewQuery>;

export const CompanyOverviewMetrics = z.object({
  cash: moneyString,
  receivable: z.object({ outstanding: moneyString, overdue: moneyString }),
  payable: z.object({ outstanding: moneyString, overdue: moneyString }),
  /** Тухайн сарын (date-ийн сар) цэвэр ашиг */
  monthProfit: moneyString,
  tasks: DashboardTasks,
  lastClosedPeriod: z.object({ year: z.number().int(), month: z.number().int() }).nullable(),
});
export type CompanyOverviewMetrics = z.infer<typeof CompanyOverviewMetrics>;

export const CompanyOverviewRow = z.object({
  company: CompanySummary,
  /** Захиалгагүй компани → null */
  subscription: z
    .object({
      status: SubscriptionStatus,
      planName: z.string(),
      /** SubscriptionInfo.daysLeft-тэй ижил дүрэм */
      daysLeft: z.number().int().nullable(),
    })
    .nullable(),
  metrics: CompanyOverviewMetrics.nullable(),
  error: z.string().nullable(),
});
export type CompanyOverviewRow = z.infer<typeof CompanyOverviewRow>;

export const CompaniesOverview = z.object({
  date: isoDate,
  rows: z.array(CompanyOverviewRow),
  /** Гишүүн компанийн тоо PRACTICE_MAX_COMPANIES-аас их бол true (эхний N-ийг буцаасан) */
  truncated: z.boolean(),
});
export type CompaniesOverview = z.infer<typeof CompaniesOverview>;
