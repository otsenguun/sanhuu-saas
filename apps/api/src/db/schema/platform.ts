import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Platform schema — RLS-гүй (хэрэглэгч олон компанийн жагсаалтаа харах ёстой).
 * Эзэмшигч: platform агент. Багана НЭМЖ болно, нэр өөрчлөх/устгахгүй (ledger үүнийг reference хийнэ).
 */
export const platform = pgSchema('platform');

export const companyRole = platform.enum('company_role', [
  'owner',
  'chief_accountant',
  'accountant',
  'cashier',
  'viewer',
]);

export const users = platform.table('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** TOTP нууц — AES-256-GCM-ээр шифрлэсэн. Setup хийхэд хадгалж, enable хийтэл totpEnabledAt = null */
  totpSecretEnc: text('totp_secret_enc'),
  /** null = 2FA идэвхгүй */
  totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
  /** Сүүлд амжилттай ашигласан TOTP алхам (floor(unix/30)) — нэг кодыг дахин ашиглахаас сэргийлнэ */
  totpLastStep: integer('totp_last_step'),
  /** 2FA кодын дараалсан буруу оролдлого; амжилттай үед 0 */
  mfaFailedCount: integer('mfa_failed_count').notNull().default(0),
  mfaLockedUntil: timestamp('mfa_locked_until', { withTimezone: true }),
  /** Платформын (SaaS оператор) админ — зөвхөн серверийн скриптээр (admin:grant) олгоно */
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  /** Сүүлд амжилттай нэвтэрсэн (админ самбарт) */
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

export const companies = platform.table('companies', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  registrationNumber: text('registration_number').notNull(),
  isVatPayer: boolean('is_vat_payer').notNull().default(false),
  fiscalYearStartMonth: integer('fiscal_year_start_month').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const companyUsers = platform.table(
  'company_users',
  {
    companyId: uuid('company_id').notNull().references(() => companies.id),
    userId: uuid('user_id').notNull().references(() => users.id),
    role: companyRole('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.userId] }), index().on(t.userId)],
);

/** Refresh token: зөвхөн sha256 hash хадгална. Refresh бүрт rotate (хуучныг revoke) хийнэ. */
export const refreshTokens = platform.table(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

/** 2FA сэргээх кодууд — нэг удаагийн, зөвхөн sha256 hash хадгална */
export const mfaRecoveryCodes = platform.table(
  'mfa_recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

/**
 * Компанид урих урилга. Token-ий зөвхөн sha256 hash хадгална.
 * Хүлээгдэж буй (accepted_at, revoked_at хоёул null) урилга компани+имэйлээр нэг л байна
 * (хугацаа дууссан хүлээгдэж буй урилгыг шинээр урихын өмнө revoke хийнэ).
 */
export const companyInvitations = platform.table(
  'company_invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id').notNull().references(() => companies.id),
    /** Жижиг үсгээр (normalizeEmail) */
    email: text('email').notNull(),
    role: companyRole('role').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: uuid('invited_by').notNull().references(() => users.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: uuid('accepted_by').references(() => users.id),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.companyId),
    uniqueIndex('company_invitations_pending_uq')
      .on(t.companyId, t.email)
      .where(sql`accepted_at is null and revoked_at is null`),
  ],
);

/**
 * Үйлдлийн түүх — зөвхөн нэмэгдэнэ. db-setup.mjs апп role-оос UPDATE/DELETE/TRUNCATE эрхийг хасна.
 * company_id = null: компанигүй үйлдэл (нэвтрэлт, 2FA). user_id = null: нэвтрээгүй (буруу нууц үг).
 * Request body хадгалахгүй.
 */
export const auditLog = platform.table(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** FK-гүй: компани/хэрэглэгч устсан ч түүх үлдэнэ (апп role audit мөр устгах эрхгүй) */
    companyId: uuid('company_id'),
    userId: uuid('user_id'),
    /** '<METHOD> <route pattern>' эсвэл AuditAction ('auth.login' г.м.) */
    action: text('action').notNull(),
    method: text('method'),
    path: text('path'),
    entityId: text('entity_id'),
    statusCode: integer('status_code'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    meta: jsonb('meta').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.companyId, t.createdAt),
    index().on(t.userId, t.createdAt),
    // Нэвтрэлтийн rate limit (AuthThrottleService) — буруу оролдлогыг имэйл / IP-аар тоолно
    index('audit_log_login_failed_email_idx')
      .on(sql`(${t.meta}->>'email')`, t.createdAt)
      .where(sql`action = 'auth.login_failed'`),
    index('audit_log_auth_ip_idx')
      .on(t.ip, t.createdAt)
      .where(sql`action in ('auth.login_failed', 'auth.register')`),
  ],
);

/**
 * Нууц үг сэргээх token — зөвхөн sha256 hash. Нэг удаагийн (used_at), PASSWORD_RESET_TTL_MINUTES хүчинтэй.
 * Шинэ хүсэлт гарахад тухайн хэрэглэгчийн ашиглаагүй token-уудыг used_at = now() болгож хүчингүй болгоно.
 */
export const passwordResetTokens = platform.table(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);
