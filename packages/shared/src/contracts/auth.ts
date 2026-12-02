import { z } from 'zod';
import { uuid } from './common';

/**
 * POST /api/auth/register  body: RegisterInput -> AuthResponse (+ refresh cookie)
 * POST /api/auth/login     body: LoginInput    -> LoginResponse (AuthResponse + refresh cookie, эсвэл MfaChallenge)
 * POST /api/auth/refresh   (cookie)            -> AuthResponse (refresh token rotate хийнэ)
 * POST /api/auth/logout    (cookie)            -> 204
 * GET  /api/auth/me        (Bearer)            -> MeResponse
 * Access token: Authorization: Bearer <jwt>, 15 минут. Refresh: 30 хоног, httpOnly cookie.
 */
export const RegisterInput = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Нууц үг хамгийн багадаа 8 тэмдэгт'),
  fullName: z.string().min(2).max(120),
});
export type RegisterInput = z.infer<typeof RegisterInput>;

export const LoginInput = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof LoginInput>;

export const UserDto = z.object({ id: uuid, email: z.string(), fullName: z.string() });
export type UserDto = z.infer<typeof UserDto>;

export const AuthResponse = z.object({ accessToken: z.string(), user: UserDto });
export type AuthResponse = z.infer<typeof AuthResponse>;

/**
 * Хоёр шаттай баталгаажуулалт (TOTP, RFC 6238: SHA1, 6 орон, 30 сек, ±1 алхам).
 *
 * POST /api/auth/login        -> LoginResponse. 2FA идэвхтэй бол MfaChallenge (cookie тавихгүй, 200).
 * POST /api/auth/login/mfa    body: MfaLoginInput -> AuthResponse (+ refresh cookie)
 *      401: mfaToken буруу/хугацаа дууссан эсвэл код буруу; 429: олон удаа буруу (MFA_LOCK_MINUTES түгжинэ)
 * GET  /api/auth/mfa          (Bearer) -> MfaStatus
 * POST /api/auth/mfa/setup    (Bearer) -> MfaSetup. Шинэ нууц үүсгэж хадгална (идэвхжээгүй). 2FA аль хэдийн
 *      идэвхтэй бол 409.
 * POST /api/auth/mfa/enable   (Bearer) body: MfaCodeInput -> MfaRecoveryCodes. Setup-ийн кодыг шалгаж идэвхжүүлнэ.
 * POST /api/auth/mfa/disable  (Bearer) body: MfaDisableInput -> 204
 * POST /api/auth/mfa/recovery-codes (Bearer) body: MfaCodeInput -> MfaRecoveryCodes (хуучныг хүчингүй болгоно)
 *
 * mfaToken: 5 минутын, зөвхөн /login/mfa-д хүчинтэй (access token-оор ашиглах боломжгүй).
 * Нэг TOTP кодыг хоёр дахин ашиглахгүй (replay). Сэргээх код нэг удаагийн.
 */
export const MFA_TOKEN_TTL_SECONDS = 300;
export const MFA_MAX_FAILED_ATTEMPTS = 5;
export const MFA_LOCK_MINUTES = 15;
export const MFA_RECOVERY_CODE_COUNT = 10;

export const MfaChallenge = z.object({ mfaRequired: z.literal(true), mfaToken: z.string() });
export type MfaChallenge = z.infer<typeof MfaChallenge>;

export const LoginResponse = z.union([AuthResponse, MfaChallenge]);
export type LoginResponse = z.infer<typeof LoginResponse>;

export function isMfaChallenge(res: LoginResponse): res is MfaChallenge {
  return (res as MfaChallenge).mfaRequired === true;
}

/** 6 оронтой TOTP эсвэл сэргээх код ('xxxxx-xxxxx', том жижиг үсэг/зураас хамаарахгүй) */
export const MfaCode = z.string().trim().min(6).max(20);

export const MfaLoginInput = z.object({ mfaToken: z.string().min(1), code: MfaCode });
export type MfaLoginInput = z.infer<typeof MfaLoginInput>;

export const MfaCodeInput = z.object({ code: MfaCode });
export type MfaCodeInput = z.infer<typeof MfaCodeInput>;

export const MfaDisableInput = z.object({ password: z.string().min(1), code: MfaCode });
export type MfaDisableInput = z.infer<typeof MfaDisableInput>;

export const MfaStatus = z.object({
  enabled: z.boolean(),
  /** ISO datetime; идэвхгүй бол null */
  enabledAt: z.string().nullable(),
  recoveryCodesRemaining: z.number().int(),
});
export type MfaStatus = z.infer<typeof MfaStatus>;

export const MfaSetup = z.object({
  /** Base32 (Google Authenticator-т гараар оруулах) */
  secret: z.string(),
  /** otpauth://totp/Sanhuu:<email>?secret=...&issuer=Sanhuu — QR болгож харуулна */
  otpauthUrl: z.string(),
});
export type MfaSetup = z.infer<typeof MfaSetup>;

export const MfaRecoveryCodes = z.object({
  /** Нэг удаа л харагдана */
  recoveryCodes: z.array(z.string()),
});
export type MfaRecoveryCodes = z.infer<typeof MfaRecoveryCodes>;

/**
 * Нууц үг сэргээх / солих. Имэйл: SMTP (SMTP_URL, MAIL_FROM); dev-д apps/api/.mail-outbox/ руу файл бичнэ.
 *
 * POST /api/auth/password/forgot  body: ForgotPasswordInput -> 204
 *      Имэйл бүртгэлтэй эсэхийг ИЛЧЛЭХГҮЙ (үргэлж 204). Бүртгэлтэй, идэвхтэй бол сэргээх линк илгээнэ:
 *      `${WEB_ORIGIN}/reset-password?token=<token>` (PASSWORD_RESET_TTL_MINUTES хүчинтэй, нэг удаагийн;
 *      шинэ хүсэлт өмнөх ашиглаагүй token-уудыг хүчингүй болгоно). 429: хэт олон хүсэлт (имэйл/IP-ээр).
 * POST /api/auth/password/reset   body: ResetPasswordInput -> 204
 *      400: token буруу / хугацаа дууссан / ашигласан (нэг ижил мессеж). Амжилттай бол бүх сессийг
 *      (refresh token) хүчингүй болгоно. 2FA идэвхтэй хэвээр (нэвтрэхэд код асууна).
 * POST /api/auth/password/change  (Bearer) body: ChangePasswordInput -> 204
 *      400: одоогийн нууц үг буруу. Одоогийн сессээс (refresh cookie) бусад бүх сессийг хүчингүй болгоно.
 */
export const PASSWORD_RESET_TTL_MINUTES = 60;

const NewPassword = z.string().min(8, 'Нууц үг хамгийн багадаа 8 тэмдэгт').max(200);

export const ForgotPasswordInput = z.object({ email: z.string().email() });
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordInput>;

export const ResetPasswordInput = z.object({ token: z.string().min(1).max(200), password: NewPassword });
export type ResetPasswordInput = z.infer<typeof ResetPasswordInput>;

export const ChangePasswordInput = z.object({ currentPassword: z.string().min(1), newPassword: NewPassword });
export type ChangePasswordInput = z.infer<typeof ChangePasswordInput>;
