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

export interface AuthThrottleConfig {
  /** Буруу нэвтрэлтийг тоолох цонх (минут) */
  windowMinutes: number;
  /** Нэг имэйл рүү цонхонд зөвшөөрөх буруу оролдлого (бүх IP-ээс) */
  maxFailsPerEmail: number;
  /** Нэг IP-ээс цонхонд зөвшөөрөх буруу оролдлого (бүх имэйлд) */
  maxFailsPerIp: number;
  /** Нэг IP-ээс 1 цагт үүсгэх бүртгэл */
  maxRegistersPerIpPerHour: number;
  /** Нууц үг сэргээх хүсэлт: нэг имэйлд 1 цагт */
  maxResetPerEmailPerHour: number;
  /** Нууц үг сэргээх хүсэлт: нэг IP-ээс 1 цагт */
  maxResetPerIpPerHour: number;
}

/** Эерэг бүхэл тоо; 0 = хязгааргүй. Тохируулаагүй бол default, харин NODE_ENV=test үед хязгааргүй. */
function limitEnv(name: string, def: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return process.env.NODE_ENV === 'test' ? Infinity : def;
  const n = Number(raw);
  if (n === 0) return Infinity;
  return Number.isInteger(n) && n > 0 ? n : def;
}

/** Нэвтрэлт/бүртгэлийн brute-force хамгаалалт. Дуудлага бүрт env-ээс уншина (тестэд солиход хялбар). */
export function authThrottleConfig(): AuthThrottleConfig {
  const w = Number(process.env.AUTH_THROTTLE_WINDOW_MINUTES);
  return {
    windowMinutes: Number.isInteger(w) && w > 0 ? w : 15,
    maxFailsPerEmail: limitEnv('AUTH_MAX_FAILS_PER_EMAIL', 10),
    maxFailsPerIp: limitEnv('AUTH_MAX_FAILS_PER_IP', 30),
    maxRegistersPerIpPerHour: limitEnv('AUTH_MAX_REGISTERS_PER_IP', 10),
    maxResetPerEmailPerHour: limitEnv('AUTH_MAX_RESET_PER_EMAIL', 3),
    maxResetPerIpPerHour: limitEnv('AUTH_MAX_RESET_PER_IP', 10),
  };
}

/** MFA_ENCRYPTION_KEY (2FA нууцын шифрлэлтийн түлхүүр). Production-д заавал. */
export function mfaEncryptionKeyRaw(): string | undefined {
  const raw = process.env.MFA_ENCRYPTION_KEY;
  if (!raw && isProduction()) throw new Error('MFA_ENCRYPTION_KEY env production-д заавал тохируулах ёстой');
  return raw || undefined;
}
