import type { SignOptions } from 'jsonwebtoken';

/**
 * Platform модулийн env тохиргоо. ConfigModule.forRoot() .env-ийг process.env руу ачаалсны дараа
 * (DI үед) уншина — тиймээс ConfigService-ээс хамааралгүй.
 */
export function accessTokenSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_ACCESS_SECRET env тохируулаагүй эсвэл 32 тэмдэгтээс богино байна');
  }
  return secret;
}

export function accessTokenTtl(): SignOptions['expiresIn'] {
  const raw = (process.env.JWT_ACCESS_TTL ?? '15m').trim();
  return (/^\d+$/.test(raw) ? Number(raw) : raw) as SignOptions['expiresIn'];
}

export function refreshTtlDays(): number {
  const days = Number(process.env.REFRESH_TTL_DAYS ?? 30);
  return Number.isFinite(days) && days > 0 ? days : 30;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

/** MFA_ENCRYPTION_KEY (2FA нууцын шифрлэлтийн түлхүүр). Production-д заавал. */
export function mfaEncryptionKeyRaw(): string | undefined {
  const raw = process.env.MFA_ENCRYPTION_KEY;
  if (!raw && isProduction()) throw new Error('MFA_ENCRYPTION_KEY env production-д заавал тохируулах ёстой');
  return raw || undefined;
}
