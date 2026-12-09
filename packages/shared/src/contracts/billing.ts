import { z } from 'zod';
import { moneyString, uuid } from './common';

/**
 * Захиалга, төлбөр (Billing) — платформын түвшний SaaS захиалга (компани бүрт нэг одоогийн захиалга).
 * Үнэ MNT, мөнгө string ("49000.00"). Огноо-цаг: ISO 8601 string (UTC).
 *
 *   GET  /api/billing/plans                       Bearer                         -> BillingPlan[]
 *        Идэвхтэй багцууд (sortOrder-оор).
 *   GET  /api/billing/subscription                Bearer + X-Company-Id, бүх гишүүн -> SubscriptionInfo
 *        Одоогийн захиалга + багц + үлдсэн хоног + бичих эрхтэй эсэх (canWrite).
 *   POST /api/billing/checkout  CheckoutInput     owner                          -> BillingInvoiceDetail (201)
 *        Хүлээгдэж буй (pending) нэхэмжлэх + QPay нэхэмжлэх үүсгэж QR, банкны аппын deeplink буцаана.
 *        Ижил багц/хугацаа/дүнтэй, хүчинтэй pending нэхэмжлэх байвал шинээр үүсгэхгүй, түүнийг буцаана.
 *        Багц олдохгүй → 404; QPay тохируулаагүй → 503; QPay алдаа → 502.
 *   GET  /api/billing/invoices                    owner, chief_accountant        -> BillingInvoice[]
 *        Сүүлийн 100 нэхэмжлэх, шинэ нь эхэндээ.
 *   GET  /api/billing/invoices/:id/status         owner, chief_accountant        -> BillingInvoiceDetail
 *        pending бол QPay `payment/check`-ээр дахин шалгана (төлөгдсөн бол захиалгыг идэвхжүүлнэ).
 *        Веб QR харуулж байх хугацаандаа ~5 секунд тутам дуудна (polling).
 *   POST /api/billing/qpay/callback?invoice=<id>&token=<hmac>   нийтийн (QPay дуудна) -> QpayCallbackResponse
 *        Body-д итгэхгүй — QPay `payment/check`-ээр баталгаажуулна. Idempotent. Буруу token → 403.
 *
 * Захиалгын төлөв (SubscriptionStatus):
 *   Компани үүсэхэд 30 хоногийн `trialing` (Бизнес багц) автоматаар үүснэ.
 *   trialing/active хугацаа дуусвал → `grace` (7 хоног, бичих эрхтэй) → `read_only` (зөвхөн унших).
 *   Өгөгдлийг ХЭЗЭЭ Ч устгахгүй.
 *   Төлбөр орвол: нэхэмжлэх paid, захиалга active, багц солигдоно, хугацаа max(одоо, currentPeriodEnd)-ээс
 *   1 сар / 1 жилээр сунгагдана (хугацаа дуусахаас өмнө сунгавал хуримтлагдана; туршилтын үлдсэн хоног ч хадгалагдана).
 * Бичих хориг: `read_only`/`cancelled` компанийн X-Company-Id-тэй, GET-ээс бусад tenant хүсэлт →
 *   402 { statusCode: 402, message: SUBSCRIPTION_READ_ONLY_MESSAGE }. Billing endpoint-ууд (төлбөр төлөх) нээлттэй.
 *
 * Модулийн эрх (entitlement): багцын modules-д ороогүй модулийн (inventory, fixed_assets, payroll г.м.) tenant
 *   БИЧИХ хүсэлт (GET-ээс бусад) → 403 { statusCode: 403, message: moduleNotInPlanMessage(module), error: MODULE_NOT_IN_PLAN }.
 *   Унших (GET) хэвээр нээлттэй — багц бууруулсан компанийн өгөгдлийг харж, тайлан гаргаж болно.
 *   Бараатай мөртэй (itemId) нэхэмжлэх үүсгэх/засах/батлах → inventory модуль шаардлагатай (мөн 403).
 *   Захиалгагүй компани (subscription = null) → бүх модуль нээлттэй. Туршилтын (trialing) үе → багцын (Бизнес) модулиуд.
 */

export const TRIAL_DAYS = 30;
export const GRACE_DAYS = 7;
/** Компани үүсэхэд туршилтад өгөх багц */
export const TRIAL_PLAN_CODE = 'business';
/** Бичих хориг (402)-ийн HTTP статус ба мессеж — веб үүгээр таньж төлбөрийн хуудас руу чиглүүлнэ */
export const PAYMENT_REQUIRED_STATUS = 402;
export const SUBSCRIPTION_READ_ONLY_MESSAGE =
  'Захиалгын хугацаа дууссан тул зөвхөн унших горимд байна. Төлбөрөө төлж захиалгаа сунгана уу.';

export const BillingPeriod = z.enum(['monthly', 'yearly']);
export type BillingPeriod = z.infer<typeof BillingPeriod>;
export const BillingPeriodLabel: Record<BillingPeriod, string> = {
  monthly: 'Сараар',
  yearly: 'Жилээр',
};

export const SubscriptionStatus = z.enum(['trialing', 'active', 'past_due', 'grace', 'read_only', 'cancelled']);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatus>;
export const SubscriptionStatusLabel: Record<SubscriptionStatus, string> = {
  trialing: 'Туршилт',
  active: 'Идэвхтэй',
  past_due: 'Төлбөр хоцорсон',
  grace: 'Нэмэлт хугацаа',
  read_only: 'Зөвхөн унших',
  cancelled: 'Цуцлагдсан',
};

export const BillingInvoiceStatus = z.enum(['pending', 'paid', 'cancelled', 'expired']);
export type BillingInvoiceStatus = z.infer<typeof BillingInvoiceStatus>;
export const BillingInvoiceStatusLabel: Record<BillingInvoiceStatus, string> = {
  pending: 'Төлөгдөөгүй',
  paid: 'Төлөгдсөн',
  cancelled: 'Цуцлагдсан',
  expired: 'Хугацаа дууссан',
};

/** Багцаар нээгдэх модулиуд (entitlement) */
export const BillingModuleCode = z.enum([
  'ledger',
  'treasury',
  'partners',
  'ebarimt',
  'reports',
  'inventory',
  'fixed_assets',
  'payroll',
]);
export type BillingModuleCode = z.infer<typeof BillingModuleCode>;

/** 403-ийн error талбар — web upsell мэдэгдэлд таних */
export const MODULE_NOT_IN_PLAN = 'MODULE_NOT_IN_PLAN';
export const moduleNotInPlanMessage = (m: BillingModuleCode): string =>
  `Таны багцад «${BillingModuleLabel[m]}» модуль ороогүй тул бүртгэл хийх боломжгүй — харах горимд байна. Багцаа ахиулна уу.`;
export const BillingModuleLabel: Record<BillingModuleCode, string> = {
  ledger: 'Ерөнхий журнал',
  treasury: 'Мөнгөн хөрөнгө',
  partners: 'Тооцоо, харилцагч',
  ebarimt: 'И-баримт',
  reports: 'Тайлан',
  inventory: 'Бараа материал',
  fixed_assets: 'Үндсэн хөрөнгө',
  payroll: 'Цалин',
};

export const BillingPlan = z.object({
  id: uuid,
  /** 'starter' | 'business' | 'office' (seed) — DB-д нэмэгдэж болох тул string */
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  monthlyPrice: moneyString,
  yearlyPrice: moneyString,
  /** null = хязгааргүй */
  maxUsers: z.number().int().nullable(),
  /** Нэг эзэмшигчийн компанийн тоо; null = хязгааргүй */
  maxCompanies: z.number().int().nullable(),
  modules: z.array(BillingModuleCode),
});
export type BillingPlan = z.infer<typeof BillingPlan>;

export const CompanySubscription = z.object({
  id: uuid,
  status: SubscriptionStatus,
  plan: BillingPlan,
  /** Туршилтын үед (хэзээ ч төлөөгүй) null */
  period: BillingPeriod.nullable(),
  currentPeriodStart: z.string().nullable(),
  /** Туршилтын үед = trialEndsAt */
  currentPeriodEnd: z.string().nullable(),
  trialEndsAt: z.string().nullable(),
  /** grace/read_only төлөвт л утгатай: энэ хугацаанаас хойш read_only болно (болсон) */
  graceEndsAt: z.string().nullable(),
});
export type CompanySubscription = z.infer<typeof CompanySubscription>;

export const SubscriptionInfo = z.object({
  /** Захиалгагүй (billing-ээс өмнө үүссэн) компани → null, хязгаарлалтгүй */
  subscription: CompanySubscription.nullable(),
  /** false бол бичих (GET-ээс бусад) хүсэлт 402 буцна */
  canWrite: z.boolean(),
  /**
   * Үлдсэн хоног (дээш тоймлосон): trialing/active/past_due → currentPeriodEnd хүртэл, grace → graceEndsAt хүртэл,
   * read_only/cancelled → 0, захиалгагүй → null.
   */
  daysLeft: z.number().int().nullable(),
  /** Нээлттэй модулиуд (багцынх); null = хязгааргүй (захиалгагүй) */
  modules: z.array(BillingModuleCode).nullable(),
});
export type SubscriptionInfo = z.infer<typeof SubscriptionInfo>;

export const CheckoutInput = z.object({
  planCode: z.string().trim().min(1, 'Багц сонгоно уу').max(50),
  period: BillingPeriod,
});
export type CheckoutInput = z.infer<typeof CheckoutInput>;

/** Банкны аппын холбоос (QPay `urls`) */
export const QpayDeeplink = z.object({
  name: z.string(),
  description: z.string().nullable(),
  logo: z.string().nullable(),
  link: z.string(),
});
export type QpayDeeplink = z.infer<typeof QpayDeeplink>;

/**
 * Захиалгын төлбөрийн e-barimt (манай SaaS-ийн борлуулалт). Нэхэмжлэх paid болох transaction-д мөр үүснэ
 * (outbox) — дараа нь operator PosAPI руу илгээнэ; амжилтгүй бол lifecycle job backoff-оор дахин оролдоно.
 *   pending  — илгээхийг хүлээж буй / дахин оролдож буй
 *   issued   — ТЕГ-т бүртгэгдсэн (ddtd, qrData, lottery)
 *   failed   — оролдлогын дээд хязгаарт хүрсэн эсвэл дахин оролдох боломжгүй алдаа (админ шалгана)
 *   disabled — төлбөр орох үед operator e-barimt тохируулаагүй байсан (баримт гарахгүй)
 * Үйлчлүүлэгч компанийн регистрээр ТТД олдож, компани НӨАТ төлөгч бол B2B, үгүй бол B2C.
 */
export const BillingReceiptStatus = z.enum(['pending', 'issued', 'failed', 'disabled']);
export type BillingReceiptStatus = z.infer<typeof BillingReceiptStatus>;

export const BillingReceipt = z.object({
  status: BillingReceiptStatus,
  type: z.enum(['B2C_RECEIPT', 'B2B_RECEIPT']).nullable(),
  /** ДДТД (баримтын дугаар) */
  ddtd: z.string().nullable(),
  /** B2C-д сугалааны дугаар */
  lottery: z.string().nullable(),
  /** QR-ийн текст (вебд QR зурна) */
  qrData: z.string().nullable(),
  /** ISO datetime */
  issuedAt: z.string().nullable(),
  /** Хэрэглэгчид харуулж болох Монгол тайлбар (нууц мэдээлэлгүй) */
  error: z.string().nullable(),
});
export type BillingReceipt = z.infer<typeof BillingReceipt>;

export const BillingInvoice = z.object({
  id: uuid,
  /** "ТН-2026-000001" (жил бүр 1-ээс) */
  number: z.string(),
  planCode: z.string(),
  planName: z.string(),
  period: BillingPeriod,
  amount: moneyString,
  status: BillingInvoiceStatus,
  createdAt: z.string(),
  /** Энэ хугацаанаас хойш pending нэхэмжлэх expired болно (төлөгдвөл ч хүлээн авна) */
  expiresAt: z.string().nullable(),
  paidAt: z.string().nullable(),
  /** Төлөгдөөгүй нэхэмжлэхэд null */
  ebarimt: BillingReceipt.nullable(),
});
export type BillingInvoice = z.infer<typeof BillingInvoice>;

export const BillingInvoiceDetail = BillingInvoice.extend({
  /** QR-ийн текст (өөрөө QR зурах бол) */
  qrText: z.string().nullable(),
  /** QR зураг: base64 PNG (`data:image/png;base64,` угтваргүй) */
  qrImage: z.string().nullable(),
  /** QPay-ийн богино холбоос (веб хөтөчөөс төлөх) */
  paymentUrl: z.string().nullable(),
  deeplinks: z.array(QpayDeeplink),
});
export type BillingInvoiceDetail = z.infer<typeof BillingInvoiceDetail>;

export const QpayCallbackResponse = z.object({
  invoiceId: uuid,
  status: BillingInvoiceStatus,
});
export type QpayCallbackResponse = z.infer<typeof QpayCallbackResponse>;
