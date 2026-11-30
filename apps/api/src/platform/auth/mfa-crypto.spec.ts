import { randomBytes } from 'node:crypto';
import { decryptSecret, encryptSecret } from './mfa-crypto';
import { generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode } from './recovery-codes';

describe('mfa-crypto', () => {
  const key = randomBytes(32);

  it('round trip', () => {
    const enc = encryptSecret('JBSWY3DPEHPK3PXP', key);
    expect(enc.startsWith('v1.')).toBe(true);
    expect(enc).not.toContain('JBSWY3DP');
    expect(decryptSecret(enc, key)).toBe('JBSWY3DPEHPK3PXP');
    expect(encryptSecret('x', key)).not.toBe(encryptSecret('x', key));
  });

  it('tamper / буруу түлхүүр / формат', () => {
    const [v, iv, tag, ct] = encryptSecret('secret', key).split('.');
    const flipped = Buffer.from(ct, 'base64url');
    flipped[0] ^= 1;
    expect(() => decryptSecret([v, iv, tag, flipped.toString('base64url')].join('.'), key)).toThrow();
    expect(() => decryptSecret(encryptSecret('secret', key), randomBytes(32))).toThrow();
    expect(() => decryptSecret('v2.a.b.c', key)).toThrow();
  });
});

describe('recovery codes', () => {
  it('normalize + hash', () => {
    expect(normalizeRecoveryCode(' AbCde-FGH23 ')).toBe('abcdefgh23');
    expect(hashRecoveryCode('abcde-fgh23')).toBe(hashRecoveryCode('ABCDE FGH23'));
  });

  it('формат, давхцалгүй', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  });
});
