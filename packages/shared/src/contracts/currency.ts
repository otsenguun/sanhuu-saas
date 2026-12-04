import { z } from 'zod';
import Decimal from 'decimal.js';
import { isoDate, moneyString, uuid } from './common';

/**
 * Iteration 11: Гадаад валют.
 *
 * Суурь (бүртгэлийн) валют нь үргэлж MNT: журналын debit/credit нь төгрөгөөр. Валютын дансны (accounts.currency)
 * мөр бүр нэмэлтээр валютын дүнтэй (amountCurrency). Ханш = тухайн өдрийн Монголбанкны албан ханш (1 валют = N ₮).
 * Ханшийн тэгшитгэл: үеийн эцэст валютын үлдэгдэл × ханш − төгрөгийн үлдэгдэл → ханшийн зөрүүний олз/гарз.
 */
export const BASE_CURRENCY = 'MNT' as const;

export const CurrencyCode = z.enum(['USD', 'EUR', 'CNY', 'RUB', 'JPY', 'KRW', 'GBP', 'CHF', 'HKD', 'SGD', 'AUD', 'CAD', 'KZT']);
export type CurrencyCode = z.infer<typeof CurrencyCode>;
export const CurrencyLabel: Record<CurrencyCode, string> = {
  USD: 'Америк доллар',
  EUR: 'Евро',
  CNY: 'Хятад юань',
  RUB: 'Орос рубль',
  JPY: 'Япон иен',
  KRW: 'Солонгос вон',
  GBP: 'Английн фунт',
  CHF: 'Швейцарь франк',
  HKD: 'Хонконг доллар',
  SGD: 'Сингапур доллар',
  AUD: 'Австрали доллар',
  CAD: 'Канад доллар',
  KZT: 'Казахстан тэнгэ',
};

/** Ханш: эерэг, бутархай 6 орон хүртэл ("3450.12", "23.456789") */
export const rateString = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,6})?$/, 'Ханш буруу байна (жишээ нь 3450.25)')
  .refine((s) => new Decimal(s).gt(0), 'Ханш 0-ээс их байна');

/** Валютын дүн: сөрөг биш, 2 орон ("1000.00") */
export const currencyAmountString = z
  .string()
  .regex(/^\d{1,15}(\.\d{1,2})?$/, 'Валютын дүн буруу байна (жишээ нь 1000.00)');

export const ExchangeRate = z.object({
  id: uuid,
  currency: CurrencyCode,
  date: isoDate,
  rate: z.string(),
  createdAt: z.string(),
});
export type ExchangeRate = z.infer<typeof ExchangeRate>;

/** Нэг өдрийн хэд хэдэн валютын ханшийг нэг дор оруулна (байгаа бол шинэчилнэ) */
export const UpsertExchangeRatesInput = z.object({
  date: isoDate,
  rates: z
    .array(z.object({ currency: CurrencyCode, rate: rateString }))
    .min(1, 'Хамгийн багадаа нэг ханш')
    .refine((rs) => new Set(rs.map((r) => r.currency)).size === rs.length, 'Нэг валют давхардсан байна'),
});
export type UpsertExchangeRatesInput = z.infer<typeof UpsertExchangeRatesInput>;

export const ExchangeRateQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  currency: CurrencyCode.optional(),
});
export type ExchangeRateQuery = z.infer<typeof ExchangeRateQuery>;

/** Огноонд хамаарах ханш: тухайн өдрийн, байхгүй бол өмнөх хамгийн сүүлийн */
export const EffectiveRateQuery = z.object({ currency: CurrencyCode, date: isoDate });
export const EffectiveRate = z.object({ currency: CurrencyCode, date: isoDate, rate: z.string(), rateDate: isoDate });
export type EffectiveRate = z.infer<typeof EffectiveRate>;

// ---------------------------------------------------------------- ханшийн тэгшитгэл

export const FxRevaluationQuery = z.object({ periodId: uuid });

/** Данс (ба тооцооны дансанд харилцагч) бүрийн тэгшитгэлийн тооцоо */
export const FxRevaluationLine = z.object({
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  partnerId: uuid.nullable(),
  partnerName: z.string().nullable(),
  currency: CurrencyCode,
  /** Валютын үлдэгдэл (Дт+ / Кт−) */
  balanceCurrency: z.string(),
  /** Төгрөгийн одоогийн үлдэгдэл (Дт+ / Кт−) */
  balanceMnt: moneyString,
  rate: z.string(),
  /** balanceCurrency × rate (2 орон) */
  revaluedMnt: moneyString,
  /** revaluedMnt − balanceMnt: эерэг бол Дт данс / Кт олз (хөрөнгөд олз, өр төлбөрт гарз) */
  difference: moneyString,
});
export type FxRevaluationLine = z.infer<typeof FxRevaluationLine>;

export const FxRevaluationPreview = z.object({
  periodId: uuid,
  date: isoDate,
  lines: z.array(FxRevaluationLine),
  /** Ханш олдоогүй валютууд — тэгшитгэл хийхийн өмнө оруулна */
  missingRates: z.array(CurrencyCode),
  totalGain: moneyString,
  totalLoss: moneyString,
  /** Энэ үед батлагдсан (буцаагдаагүй) тэгшитгэлийн бичилт */
  postedEntryId: uuid.nullable(),
  postedEntryNumber: z.string().nullable(),
  gainAccountId: uuid.nullable(),
  lossAccountId: uuid.nullable(),
});
export type FxRevaluationPreview = z.infer<typeof FxRevaluationPreview>;

/** Олз/гарзын данс: заагаагүй бол стандарт 6301 / 8301 */
export const PostFxRevaluationInput = z.object({
  periodId: uuid,
  gainAccountId: uuid.optional(),
  lossAccountId: uuid.optional(),
});
export type PostFxRevaluationInput = z.infer<typeof PostFxRevaluationInput>;
