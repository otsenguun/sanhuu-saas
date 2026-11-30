import { INVITATION_TTL_DAYS, MFA_RECOVERY_CODE_COUNT } from '@sanhuu/shared';

/**
 * Mock горимын гишүүд/2FA-ийн цэвэр логик. Жинхэнэ TOTP тооцдоггүй:
 * 6 оронтой ямар ч тоог зөвшөөрнө (mock-д л), сэргээх кодыг нэг удаа ашиглана.
 */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ALNUM = 'abcdefghjkmnpqrstuvwxyz23456789';

function randomString(alphabet: string, n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export const generateMfaSecret = (): string => randomString(B32, 32);
export const generateInviteToken = (): string => randomString(ALNUM, 40);

export function generateRecoveryCodes(count = MFA_RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => `${randomString(ALNUM, 5)}-${randomString(ALNUM, 5)}`);
}

export const normalizeRecoveryCode = (c: string): string => c.trim().toLowerCase().replaceAll('-', '');

export const isTotpShaped = (code: string): boolean => /^\d{6}$/.test(code.trim());

/**
 * Код шалгана. TOTP хэлбэртэй бол зөвшөөрнө; эс бөгөөс сэргээх код таарвал түүнийг хасаж
 * `{ ok: true, recoveryUsed: true, remaining }` буцаана.
 */
export function checkMfaCode(
  code: string,
  recoveryCodes: string[],
): { ok: boolean; recoveryUsed: boolean; remaining: string[] } {
  if (isTotpShaped(code)) return { ok: true, recoveryUsed: false, remaining: recoveryCodes };
  const n = normalizeRecoveryCode(code);
  const idx = recoveryCodes.findIndex((c) => normalizeRecoveryCode(c) === n);
  if (n.length < 6 || idx < 0) return { ok: false, recoveryUsed: false, remaining: recoveryCodes };
  return { ok: true, recoveryUsed: true, remaining: recoveryCodes.filter((_, i) => i !== idx) };
}

export const inviteExpiry = (now: Date): string => new Date(now.getTime() + INVITATION_TTL_DAYS * 86_400_000).toISOString();

/** Хязгаар хүрсэн эсэх: seatLimit null = хязгааргүй */
export const seatLimitReached = (seatsUsed: number, seatLimit: number | null): boolean =>
  seatLimit !== null && seatsUsed >= seatLimit;
