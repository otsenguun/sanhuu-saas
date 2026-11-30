import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { accessTokenSecret, mfaEncryptionKeyRaw } from '../platform.config';

/** Нууцыг шифрлэх AES-256-GCM. Формат: `v1.<iv>.<tag>.<ct>` (base64url) */
const VERSION = 'v1';

/** 32 байтын түлхүүр. MFA_ENCRYPTION_KEY: 64 hex эсвэл 32+ тэмдэгт (sha256-аар хэшлэнэ). */
export function mfaEncryptionKey(): Buffer {
  const raw = mfaEncryptionKeyRaw();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
    if (raw.length < 32) throw new Error('MFA_ENCRYPTION_KEY 32 тэмдэгтээс богино байна');
    return createHmac('sha256', 'sanhuu-mfa-key-normalize').update(raw).digest();
  }
  return deriveKey('sanhuu-mfa-secret-encryption');
}

/** mfaToken-ий түлхүүр — access token-ийнхоос ЯЛГАА */
export function mfaTokenKey(): string {
  return deriveKey('sanhuu-mfa-token-signing').toString('hex');
}

function deriveKey(label: string): Buffer {
  return createHmac('sha256', accessTokenSecret()).update(label).digest();
}

export function encryptSecret(plain: string, key: Buffer = mfaEncryptionKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [VERSION, iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function decryptSecret(enc: string, key: Buffer = mfaEncryptionKey()): string {
  const [v, iv, tag, ct] = enc.split('.');
  if (v !== VERSION || !iv || !tag || ct === undefined) throw new Error('Шифрлэсэн нууцын формат буруу');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}
