import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';

/**
 * Iteration 11b: Хаалт.
 *
 * Сарын хаалт: үе хаахаас өмнөх шалгах жагсаалт (ноорог баримт, элэгдэл, цалин, ханшийн тэгшитгэл) — анхааруулга
 * нь хаахыг хориглохгүй, нягтлан шийднэ.
 *
 * Жилийн хаалт (source='closing'):
 *  1) тайлант жилийн сүүлийн өдрөөр орлого/зардлын дансуудыг тэглэж цэвэр ашгийг «Тайлант үеийн ашиг» (5302) руу;
 *  2) дараа оны эхний өдрөөр 5302-ын үлдэгдлийг «Өмнөх үеийн хуримтлагдсан ашиг» (5301) руу шилжүүлнэ.
 * Хаалтын бичилт ОДТ-д орохгүй (хаасан жилийн ОДТ хэвээр).
 */
export const CloseCheckKey = z.enum([
  'draft_journal',
  'draft_cash',
  'draft_invoices',
  'draft_inventory',
  'depreciation',
  'payroll',
  'fx_revaluation',
]);
export type CloseCheckKey = z.infer<typeof CloseCheckKey>;

export const CloseCheckItem = z.object({
  key: CloseCheckKey,
  label: z.string(),
  status: z.enum(['ok', 'warning']),
  count: z.number().int(),
  detail: z.string(),
  /** Засах хуудас (web route) */
  link: z.string(),
});
export type CloseCheckItem = z.infer<typeof CloseCheckItem>;

export const PeriodCloseChecklist = z.object({
  periodId: uuid,
  year: z.number().int(),
  month: z.number().int(),
  startDate: isoDate,
  endDate: isoDate,
  status: z.enum(['open', 'closed']),
  items: z.array(CloseCheckItem),
  warnings: z.number().int(),
});
export type PeriodCloseChecklist = z.infer<typeof PeriodCloseChecklist>;

/** Тайлант жил = эхний сарын он (тайлант жил нээхтэй ижил) */
export const fiscalYearNumber = z.coerce.number().int().min(2000).max(2100);

export const YearEndCloseQuery = z.object({ fiscalYear: fiscalYearNumber });

export const YearEndCloseLine = z.object({
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  type: z.enum(['revenue', 'expense']),
  /** Жилийн эцсийн үлдэгдэл (Дт+ / Кт−) */
  balance: moneyString,
});
export type YearEndCloseLine = z.infer<typeof YearEndCloseLine>;

export const YearEndClosePreview = z.object({
  fiscalYear: z.number().int(),
  startDate: isoDate,
  endDate: isoDate,
  /** Дараа оны эхний өдөр — 5302 → 5301 шилжүүлгийн огноо */
  carryForwardDate: isoDate,
  lines: z.array(YearEndCloseLine),
  totalRevenue: moneyString,
  totalExpense: moneyString,
  /** Цэвэр ашиг (алдагдал бол сөрөг) */
  netProfit: moneyString,
  currentEarningsAccountId: uuid.nullable(),
  retainedEarningsAccountId: uuid.nullable(),
  closingEntryId: uuid.nullable(),
  closingEntryNumber: z.string().nullable(),
  carryForwardEntryId: uuid.nullable(),
  carryForwardEntryNumber: z.string().nullable(),
  /** Хаалт хийхэд саад болж буй зүйлс (хоосон бол хийж болно) */
  blockers: z.array(z.string()),
});
export type YearEndClosePreview = z.infer<typeof YearEndClosePreview>;

/** Данс заагаагүй бол стандарт 5302 (тайлант үеийн) / 5301 (өмнөх үеийн хуримтлагдсан ашиг) */
export const YearEndCloseInput = z.object({
  fiscalYear: fiscalYearNumber,
  currentEarningsAccountId: uuid.optional(),
  retainedEarningsAccountId: uuid.optional(),
});
export type YearEndCloseInput = z.infer<typeof YearEndCloseInput>;

export const CancelYearEndCloseInput = z.object({ fiscalYear: fiscalYearNumber });
export type CancelYearEndCloseInput = z.infer<typeof CancelYearEndCloseInput>;
