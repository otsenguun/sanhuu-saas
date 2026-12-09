import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';
import { BillingPeriod, SubscriptionStatus } from './billing';

/**
 * Платформын админ (SaaS операторын самбар, Iteration 16) — эзэмшигч: admin агент.
 * Бүх endpoint: Bearer, X-Company-Id ШААРДЛАГАГҮЙ. Хандах нөхцөл (@PlatformAdmin):
 *   users.is_platform_admin = true БА тухайн хэрэглэгчийн 2FA идэвхтэй → эс бөгөөс 403
 *   ("Платформын админ эрх шаардлагатай" / "Админ үйлдэлд 2FA заавал"). Эрхийг зөвхөн серверээс олгоно:
 *   `npm run admin:grant -w @sanhuu/api -- <email>` (DATABASE_ADMIN_URL-аар), `admin:revoke`.
 * Бүх бичих үйлдэл audit_log-д (company_id = холбогдох компани, action = 'admin.*', meta-д өөрчлөлт) бичигдэнэ.
 * Хэрэглэгчийн өмнөөс нэвтрэх (impersonation) БАЙХГҮЙ.
 *
 *   GET  /api/admin/overview                                  -> AdminOverview
 *   GET  /api/admin/companies?search&status&planCode&page&pageSize -> Paginated<AdminCompanyRow>
 *   GET  /api/admin/companies/:id                             -> AdminCompanyDetail
 *   POST /api/admin/companies/:id/extend    AdminExtendInput  -> AdminCompanyDetail
 *        trialing → trial_ends_at/current_period_end-ийг +days; active/past_due/grace/read_only → current_period_end-ийг
 *        max(одоо, current_period_end)-ээс +days, төлөв active болно (grace/read_only-оос гаргана).
 *   POST /api/admin/companies/:id/plan      AdminChangePlanInput -> AdminCompanyDetail (хугацаанд хүрэхгүй)
 *   POST /api/admin/companies/:id/manual-payment  AdminManualPaymentInput -> AdminCompanyDetail
 *        Банкны шилжүүлгээр орсон төлбөр: billing invoice (paid) + payment (provider 'manual', providerPaymentId =
 *        reference — давхардвал 409) үүсгэж захиалгыг QPay-тэй ИЖИЛ дүрмээр сунгана (applyPayment); e-barimt outbox
 *        мөр үүснэ (billing receipts — QPay-тэй адил).
 *   GET  /api/admin/users?search&page&pageSize                -> Paginated<AdminUserRow>
 *   POST /api/admin/users/:id/deactivate | /activate          -> AdminUserRow (өөрийгөө идэвхгүй болгох → 400;
 *        идэвхгүй болгоход бүх refresh token хүчингүй)
 *   POST /api/admin/users/:id/reset-mfa                       -> AdminUserRow (2FA-г цуцалж, сэргээх кодыг устгана —
 *        хэрэглэгч аппаа алдсан үед; дараа нь нууц үгээр нэвтэрч дахин идэвхжүүлнэ)
 *
 * MeResponse.isPlatformAdmin (вэбд админ цэс харуулах).
 */

export const AdminOverview = z.object({
  companies: z.number().int(),
  users: z.number().int(),
  /** Захиалгын төлвөөр тоо */
  byStatus: z.record(z.string(), z.number().int()),
  /** Багцаар идэвхтэй (active/past_due/grace) тоо */
  byPlan: z.array(z.object({ planCode: z.string(), planName: z.string(), count: z.number().int() })),
  /** Сарын давтагдах орлогын тооцоо: active/past_due/grace захиалга бүрийн сарын үнэ (жилийнх /12) */
  mrr: moneyString,
  /** 7 хоногийн дотор дуусах туршилт */
  trialsEndingSoon: z.array(z.object({ companyId: uuid, companyName: z.string(), trialEndsAt: z.string() })),
  /** Сүүлийн 30 хоногийн төлбөр */
  payments30d: z.object({ count: z.number().int(), amount: moneyString }),
  /** Сүүлийн 30 хоногт бүртгүүлсэн компани */
  newCompanies30d: z.number().int(),
});
export type AdminOverview = z.infer<typeof AdminOverview>;

export const AdminCompanyQuery = z.object({
  search: z.string().trim().max(100).optional(),
  status: SubscriptionStatus.optional(),
  planCode: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AdminCompanyQuery = z.infer<typeof AdminCompanyQuery>;

export const AdminCompanyRow = z.object({
  id: uuid,
  name: z.string(),
  registrationNumber: z.string(),
  createdAt: z.string(),
  ownerEmail: z.string().nullable(),
  memberCount: z.number().int(),
  planCode: z.string().nullable(),
  planName: z.string().nullable(),
  status: SubscriptionStatus.nullable(),
  /** trialing: trial_ends_at; бусад: current_period_end */
  endsAt: z.string().nullable(),
  /** Сүүлийн 30 хоногийн журналын бичилтийн тоо (идэвхтэй ашиглаж байгаа эсэх) */
  activity30d: z.number().int(),
});
export type AdminCompanyRow = z.infer<typeof AdminCompanyRow>;

export const AdminCompanyDetail = AdminCompanyRow.extend({
  period: BillingPeriod.nullable(),
  graceEndsAt: z.string().nullable(),
  members: z.array(z.object({ userId: uuid, email: z.string(), fullName: z.string(), role: z.string() })),
  invoices: z.array(
    z.object({
      id: uuid,
      number: z.string(),
      planCode: z.string(),
      period: BillingPeriod,
      amount: moneyString,
      status: z.string(),
      paidAt: z.string().nullable(),
      provider: z.string().nullable(),
      reference: z.string().nullable(),
    }),
  ),
  /** Энэ компанийн admin.* audit мөрүүд (сүүлийн 20) */
  adminActions: z.array(z.object({ at: z.string(), action: z.string(), byEmail: z.string().nullable(), meta: z.record(z.string(), z.unknown()).nullable() })),
});
export type AdminCompanyDetail = z.infer<typeof AdminCompanyDetail>;

export const AdminExtendInput = z.object({
  days: z.number().int().min(1).max(366),
  reason: z.string().trim().min(3).max(300),
});
export type AdminExtendInput = z.infer<typeof AdminExtendInput>;

export const AdminChangePlanInput = z.object({
  planCode: z.string().trim().min(1).max(50),
  reason: z.string().trim().min(3).max(300),
});
export type AdminChangePlanInput = z.infer<typeof AdminChangePlanInput>;

export const AdminManualPaymentInput = z.object({
  planCode: z.string().trim().min(1).max(50),
  period: BillingPeriod,
  /** Төлсөн дүн (багцын үнэтэй тэнцүү байх албагүй — хөнгөлөлт; > 0) */
  amount: moneyString.refine((v) => Number(v) > 0, 'Дүн 0-ээс их байна'),
  paidAt: isoDate,
  /** Банкны гүйлгээний дугаар/утга — давтагдашгүй */
  reference: z.string().trim().min(3).max(200),
  note: z.string().trim().max(300).default(''),
});
export type AdminManualPaymentInput = z.infer<typeof AdminManualPaymentInput>;

export const AdminUserQuery = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AdminUserQuery = z.infer<typeof AdminUserQuery>;

export const AdminUserRow = z.object({
  id: uuid,
  email: z.string(),
  fullName: z.string(),
  isActive: z.boolean(),
  isPlatformAdmin: z.boolean(),
  mfaEnabled: z.boolean(),
  companyCount: z.number().int(),
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
});
export type AdminUserRow = z.infer<typeof AdminUserRow>;
