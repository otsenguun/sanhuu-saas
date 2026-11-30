import { createHash, randomInt } from 'node:crypto';
import { MFA_RECOVERY_CODE_COUNT } from '@sanhuu/shared';

/** Төстэй тэмдэгтгүй (0/o, 1/l/i) үсэг тоо */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generateRecoveryCode(): string {
  const pick = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${pick()}-${pick()}`;
}

export function generateRecoveryCodes(count = MFA_RECOVERY_CODE_COUNT): string[] {
  const set = new Set<string>();
  while (set.size < count) set.add(generateRecoveryCode());
  return [...set];
}

/** жижиг үсэг, зай/зураасгүй */
export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[\s-]+/g, '');
}

export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}
