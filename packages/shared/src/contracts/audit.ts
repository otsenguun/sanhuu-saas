import { z } from 'zod';
import { isoDate, uuid } from './common';

/**
 * Үйлдлийн түүх (audit log). Эзэмшигч: platform (audit). Зөвхөн нэмэгдэнэ — засах/устгах боломжгүй
 * (DB түвшинд апп role-оос UPDATE/DELETE эрхийг хасна).
 *
 *   GET /api/audit-log?from&to&userId&method&search&page&pageSize -> Paginated<AuditEntry>
 *       X-Company-Id шаардлагатай; owner, chief_accountant. Шинэ нь эхэндээ.
 *
 * Бичигдэх зүйлс:
 *  - Компанийн хүрээний (X-Company-Id-тай) бүх амжилттай (2xx) POST/PUT/PATCH/DELETE хүсэлт —
 *    глобал interceptor автоматаар бичнэ. action = '<METHOD> <route pattern>',
 *    жишээ нь 'POST /api/invoicing/sales-invoices/:id/post'.
 *  - Тусгай үйлдлүүд (AuditAction): нэвтрэлт, 2FA, урилга хүлээн авах г.м. Эдгээр нь компанигүй
 *    (company_id = null) байж болох тул компанийн жагсаалтад зөвхөн company_id-тай нь харагдана.
 * Request body ХАДГАЛАХГҮЙ (нууц үг, token зэрэг алдагдахаас сэргийлнэ).
 */
export const AuditAction = {
  register: 'auth.register',
  passwordResetRequested: 'auth.password_reset_requested',
  passwordReset: 'auth.password_reset',
  passwordChanged: 'auth.password_changed',
  loginSuccess: 'auth.login',
  loginFailed: 'auth.login_failed',
  mfaChallengeFailed: 'auth.mfa_failed',
  mfaEnabled: 'auth.mfa_enabled',
  mfaDisabled: 'auth.mfa_disabled',
  mfaRecoveryCodesRegenerated: 'auth.mfa_recovery_regenerated',
  mfaRecoveryCodeUsed: 'auth.mfa_recovery_used',
  invitationAccepted: 'members.invitation_accepted',
  adminExtend: 'admin.extend',
  adminChangePlan: 'admin.change_plan',
  adminManualPayment: 'admin.manual_payment',
  adminUserDeactivate: 'admin.user_deactivate',
  adminUserActivate: 'admin.user_activate',
  adminUserResetMfa: 'admin.user_reset_mfa',
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export const AuditEntry = z.object({
  /** bigint-ийг string-ээр */
  id: z.string(),
  /** ISO datetime */
  at: z.string(),
  userId: uuid.nullable(),
  userName: z.string().nullable(),
  userEmail: z.string().nullable(),
  /** '<METHOD> <route pattern>' эсвэл AuditAction */
  action: z.string(),
  /** HTTP method; тусгай үйлдэлд null */
  method: z.string().nullable(),
  /** Бодит зам (query-гүй); тусгай үйлдэлд null */
  path: z.string().nullable(),
  /** Route-ийн :id / :userId параметр, эсвэл хариуны `id` */
  entityId: z.string().nullable(),
  statusCode: z.number().int().nullable(),
  ip: z.string().nullable(),
  /** Нэмэлт мэдээлэл (жишээ нь { role: 'accountant' }). Нууц утга агуулахгүй. */
  meta: z.record(z.string(), z.unknown()).nullable(),
});
export type AuditEntry = z.infer<typeof AuditEntry>;

export const AuditLogQuery = z.object({
  /** YYYY-MM-DD, Улаанбаатарын цагаар (Asia/Ulaanbaatar) — to-г оруулсан (тухайн өдрийн төгсгөл хүртэл) */
  from: isoDate.optional(),
  to: isoDate.optional(),
  userId: uuid.optional(),
  method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']).optional(),
  /** action эсвэл path-аас хайна */
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AuditLogQuery = z.infer<typeof AuditLogQuery>;
