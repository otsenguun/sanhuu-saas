import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';

/**
 * Удирдлагын хянах самбар (Iteration 15) — эзэмшигч: dashboard агент. Bearer + X-Company-Id, бүх гишүүн уншина.
 *
 *   GET /api/dashboard?date -> DashboardData   (date анхдагч = өнөөдөр, Улаанбаатарын цагаар)
 *
 * Бүх дүн батлагдсан бичилтээр (status posted/reversed — сторно нь өөрөө тэнцүүлнэ). source='closing' (жилийн хаалт)
 * болон 'opening' бичилтийг орлого/зардлын тооцоонд ОРУУЛАХГҮЙ.
 *   revenue = орлогын (type 'revenue') дансны Кт − Дт; expense = зардлын (type 'expense') Дт − Кт; profit = revenue − expense.
 *   month = date-ийн сар (1-нээс date хүртэл), prevMonth = өмнөх бүтэн сар, ytd = тайлант жилийн эхнээс date хүртэл.
 *   trend: date-ийн сарыг оруулаад сүүлийн 12 сар (хуучнаас шинэ рүү); cashIn/cashOut = касс/харилцахын (treasury
 *     cash_bank_accounts-ийн ЕД данс) Дт / Кт гүйлгээ, касс хоорондын шилжүүлгийг (хоёр тал нь касс/харилцах) хасна.
 *   cash: касс/харилцах данс бүрийн date хүртэлх үлдэгдэл (төгрөгөөр).
 *   receivable/payable: arap summary-тай ижил (outstanding, overdue) date-ээр.
 *   topCustomers: ytd хугацааны батлагдсан борлуулалтын нэхэмжлэхийн цэвэр дүнгээр эхний 5.
 *   inventoryValue: бараа материалын үлдэгдлийн нийт дүн date-ээр; inventory модуль багцад байхгүй эсвэл бараагүй бол null.
 *   tasks: хийх ажил — тоо болон холбоос (web) — ноорог бичилт/нэхэмжлэх/мөнгөн баримт, бүртгээгүй банкны хуулгын мөр,
 *     хугацаа хэтэрсэн нэхэмжлэх, date-ийн сараас өмнөх хаагдаагүй тайлант үе.
 */

const Pnl = z.object({ revenue: moneyString, expense: moneyString, profit: moneyString });
export type Pnl = z.infer<typeof Pnl>;

export const DashboardTrendPoint = z.object({
  /** YYYY-MM */
  period: z.string(),
  revenue: moneyString,
  expense: moneyString,
  profit: moneyString,
  cashIn: moneyString,
  cashOut: moneyString,
});
export type DashboardTrendPoint = z.infer<typeof DashboardTrendPoint>;

export const DashboardTasks = z.object({
  draftJournalEntries: z.number().int(),
  draftInvoices: z.number().int(),
  draftCashDocuments: z.number().int(),
  newBankLines: z.number().int(),
  overdueInvoices: z.number().int(),
  openPastPeriods: z.number().int(),
  /** Iteration 19: dashboard-ийн огноо хүртэл үүсээгүй давтагдах бичилтийн давталтын тоо */
  dueRecurringEntries: z.number().int(),
});
export type DashboardTasks = z.infer<typeof DashboardTasks>;

export const DashboardData = z.object({
  date: isoDate,
  cash: z.object({
    total: moneyString,
    accounts: z.array(z.object({ id: uuid, name: z.string(), kind: z.enum(['cash', 'bank']), balance: moneyString })),
  }),
  receivable: z.object({ outstanding: moneyString, overdue: moneyString }),
  payable: z.object({ outstanding: moneyString, overdue: moneyString }),
  pnl: z.object({ month: Pnl, prevMonth: Pnl, ytd: Pnl }),
  trend: z.array(DashboardTrendPoint),
  topCustomers: z.array(z.object({ partnerId: uuid, name: z.string(), revenue: moneyString })),
  inventoryValue: moneyString.nullable(),
  tasks: DashboardTasks,
});
export type DashboardData = z.infer<typeof DashboardData>;

export const DashboardQuery = z.object({ date: isoDate.optional() });
export type DashboardQuery = z.infer<typeof DashboardQuery>;
