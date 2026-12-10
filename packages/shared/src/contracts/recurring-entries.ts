import Decimal from 'decimal.js';
import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';

/**
 * Давтагдах журналын бичилт (Iteration 19) — эзэмшигч: ledger. Bearer + X-Company-Id.
 * Бичих эрх: owner, chief_accountant, accountant. Унших: бүх гишүүн. Модулийн эрх шаардахгүй (ерөнхий журнал).
 *
 *   GET    /api/ledger/recurring-entries?includeInactive         -> RecurringEntry[] (нэрээр эрэмбэлсэн)
 *   POST   /api/ledger/recurring-entries  RecurringEntryInput     -> RecurringEntry (201)
 *   GET    /api/ledger/recurring-entries/:id                      -> RecurringEntryDetail
 *   PUT    /api/ledger/recurring-entries/:id  RecurringEntryInput -> RecurringEntry
 *          Өмнө үүссэн бичилтэд нөлөөлөхгүй. startDate/frequency/dayOfMonth өөрчлөгдвөл nextDate-ийг дахин тооцно
 *          (lastGeneratedDate-ийн САРААС хойшхи эхний давталт — нэг сард хоёр бичилт үүсэхгүй: 1/10 үүссэний дараа өдрийг 20 болговол дараагийнх нь 2/20).
 *   DELETE /api/ledger/recurring-entries/:id -> 204 — нэг ч бичилт үүсгээгүй бол; үгүй бол 409 (идэвхгүй болгоно уу).
 *
 *   GET    /api/ledger/recurring-entries/due?asOf=YYYY-MM-DD -> RecurringDueItem[]
 *          Идэвхтэй загвар бүрийн asOf хүртэлх (asOf-ийг оруулаад) үүсээгүй давталтууд, огноогоор эрэмбэлсэн.
 *          asOf өгөөгүй бол өнөөдөр (Asia/Ulaanbaatar). Нэг загварт хамгийн ихдээ 36 давталт буцаана.
 *   POST   /api/ledger/recurring-entries/generate  RecurringGenerateInput -> RecurringGenerateResult (200)
 *          Давталт бүрийг огнооны дарааллаар ТУС ТУСДАА transaction-д үүсгэнэ: autoPost=true бол батлагдсан
 *          (дугаартай), false бол ноорог журнал (source='manual' — энгийн гар бичилт шиг засах/батлах/сторно хийх боломжтой).
 *          Давталт алдаатай бол (хаалттай үе, идэвхгүй данс, Дт≠Кт г.м.) тухайн загварын ҮЛДСЭН давталтыг алгасна
 *          (дараалал алдагдахгүй) — errors-д бичнэ; бусад загвар үргэлжилнэ.
 *          Давхар үүсэхгүй: (recurringEntryId, occurrenceDate) unique — зэрэг дуудсан ч нэг л удаа.
 *          Үүссэн ноорог бичилтийг устгасан ч давталт "үүссэн" хэвээр (дахин үүсгэхгүй).
 *
 * Давталтын дүрэм:
 *   anchor = startDate-ийн сар. Давталт k (k = 0,1,2,…): сар = anchor + k × step (monthly 1, quarterly 3, yearly 12),
 *   өдөр = min(dayOfMonth, тухайн сарын өдрийн тоо) — 31 = үргэлж сарын сүүлийн өдөр.
 *   startDate-аас өмнөх давталтыг алгасна; endDate (оруулаад) хүртэл. nextDate = үүсээгүй дараагийн давталт (байхгүй бол null).
 *   Тайлбар (description, мөрийн тайлбар) дахь {year}, {month} (2 оронтой), {period} (YYYY-MM)-ийг давталтын огноогоор солино.
 */

export const RecurringFrequency = z.enum(['monthly', 'quarterly', 'yearly']);
export type RecurringFrequency = z.infer<typeof RecurringFrequency>;
export const RecurringFrequencyLabel: Record<RecurringFrequency, string> = {
  monthly: 'Сар бүр',
  quarterly: 'Улирал бүр',
  yearly: 'Жил бүр',
};
export const RecurringFrequencyMonths: Record<RecurringFrequency, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/** Нэг загварт /due-д буцаах давталтын дээд хэмжээ */
export const RECURRING_MAX_DUE_PER_ENTRY = 36;

export const RecurringLineInput = z
  .object({
    accountId: uuid,
    debit: moneyString.default('0.00'),
    credit: moneyString.default('0.00'),
    description: z.string().trim().max(500).nullable().default(null),
    partnerId: uuid.nullable().default(null),
  })
  .refine((l) => {
    const d = new Decimal(l.debit);
    const c = new Decimal(l.credit);
    return d.gte(0) && c.gte(0) && d.isZero() !== c.isZero();
  }, 'Мөр бүр зөвхөн дебит эсвэл кредит дүнтэй байна');
export type RecurringLineInput = z.infer<typeof RecurringLineInput>;

export const RecurringEntryInput = z
  .object({
    name: z.string().trim().min(1).max(200),
    /** Үүсэх журналын тайлбар ({year}, {month}, {period} орлуулна) */
    description: z.string().trim().min(1).max(500),
    reference: z.string().trim().max(100).nullable().default(null),
    frequency: RecurringFrequency,
    dayOfMonth: z.number().int().min(1).max(31),
    startDate: isoDate,
    endDate: isoDate.nullable().default(null),
    /** true: шууд батлах; false: ноорог үүсгэнэ */
    autoPost: z.boolean().default(false),
    isActive: z.boolean().default(true),
    lines: z.array(RecurringLineInput).min(2, 'Хамгийн багадаа 2 мөр').max(100),
  })
  .refine((e) => !e.endDate || e.endDate >= e.startDate, { message: 'Дуусах огноо эхлэх огнооноос өмнө байж болохгүй', path: ['endDate'] })
  .refine(
    (e) => {
      const d = e.lines.reduce((a, l) => a.plus(l.debit), new Decimal(0));
      const c = e.lines.reduce((a, l) => a.plus(l.credit), new Decimal(0));
      return d.eq(c) && d.gt(0);
    },
    { message: 'Дебит, кредитийн нийлбэр тэнцүү байх ёстой', path: ['lines'] },
  );
export type RecurringEntryInput = z.infer<typeof RecurringEntryInput>;

export const RecurringLine = z.object({
  lineNo: z.number().int(),
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  debit: moneyString,
  credit: moneyString,
  description: z.string().nullable(),
  partnerId: uuid.nullable(),
  partnerName: z.string().nullable(),
});
export type RecurringLine = z.infer<typeof RecurringLine>;

export const RecurringEntry = z.object({
  id: uuid,
  name: z.string(),
  description: z.string(),
  reference: z.string().nullable(),
  frequency: RecurringFrequency,
  dayOfMonth: z.number().int(),
  startDate: isoDate,
  endDate: isoDate.nullable(),
  autoPost: z.boolean(),
  isActive: z.boolean(),
  /** Нийт дебит (= кредит) */
  amount: moneyString,
  lines: z.array(RecurringLine),
  nextDate: isoDate.nullable(),
  lastGeneratedDate: isoDate.nullable(),
  generatedCount: z.number().int(),
  createdAt: z.string(),
});
export type RecurringEntry = z.infer<typeof RecurringEntry>;

export const RecurringGeneratedItem = z.object({
  occurrenceDate: isoDate,
  /** Ноорог устгагдсан бол null */
  journalEntryId: uuid.nullable(),
  number: z.string().nullable(),
  status: z.enum(['draft', 'posted', 'reversed']).nullable(),
  createdAt: z.string(),
});
export type RecurringGeneratedItem = z.infer<typeof RecurringGeneratedItem>;

export const RecurringEntryDetail = RecurringEntry.extend({
  /** Үүсгэсэн бичилтүүд (шинэ нь эхэндээ) */
  generated: z.array(RecurringGeneratedItem),
});
export type RecurringEntryDetail = z.infer<typeof RecurringEntryDetail>;

export const RecurringDueQuery = z.object({ asOf: isoDate.optional() });
export type RecurringDueQuery = z.infer<typeof RecurringDueQuery>;

export const RecurringDueItem = z.object({
  recurringEntryId: uuid,
  name: z.string(),
  occurrenceDate: isoDate,
  amount: moneyString,
  autoPost: z.boolean(),
  /** Орлуулсан тайлбар */
  description: z.string(),
});
export type RecurringDueItem = z.infer<typeof RecurringDueItem>;

export const RecurringGenerateInput = z.object({
  asOf: isoDate,
  /** Өгөөгүй бол бүх идэвхтэй загвар */
  ids: z.array(uuid).max(500).optional(),
});
export type RecurringGenerateInput = z.infer<typeof RecurringGenerateInput>;

export const RecurringGenerateResult = z.object({
  created: z.array(
    z.object({
      recurringEntryId: uuid,
      occurrenceDate: isoDate,
      journalEntryId: uuid,
      number: z.string().nullable(),
      status: z.enum(['draft', 'posted']),
    }),
  ),
  errors: z.array(z.object({ recurringEntryId: uuid, occurrenceDate: isoDate, message: z.string() })),
});
export type RecurringGenerateResult = z.infer<typeof RecurringGenerateResult>;
