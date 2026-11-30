import { base32Decode, base32Encode, hotp, matchTotpStep, otpauthUrl, stepAt } from './totp';

// RFC 6238 Appendix B (SHA1, нууц "12345678901234567890", 8 орон)
const KEY = Buffer.from('12345678901234567890', 'ascii');
const VECTORS: Array<[number, string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('totp', () => {
  it.each(VECTORS)('RFC 6238 SHA1 vector t=%i', (t, expected) => {
    expect(hotp(KEY, stepAt(t * 1000), 8)).toBe(expected);
  });

  it('base32 RFC 4648 vectors + round trip', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('MZXW6YTBOI').toString()).toBe('foobar');
    const rnd = Buffer.from('0123456789abcdef0123', 'ascii');
    expect(base32Decode(base32Encode(rnd)).equals(rnd)).toBe(true);
    expect(() => base32Decode('1!')).toThrow();
  });

  it('±1 алхам, replay хамгаалалт', () => {
    const secret = base32Encode(KEY);
    const now = 1_000_000_000_000;
    const cur = stepAt(now);
    const code = (s: number) => hotp(KEY, s, 6);
    expect(matchTotpStep(secret, code(cur), now, null)).toBe(cur);
    expect(matchTotpStep(secret, code(cur - 1), now, null)).toBe(cur - 1);
    expect(matchTotpStep(secret, code(cur + 1), now, null)).toBe(cur + 1);
    expect(matchTotpStep(secret, code(cur + 2), now, null)).toBeNull();
    expect(matchTotpStep(secret, code(cur - 2), now, null)).toBeNull();
    expect(matchTotpStep(secret, code(cur), now, cur)).toBeNull();
    expect(matchTotpStep(secret, 'abcdef', now, null)).toBeNull();
  });

  it('otpauth url', () => {
    expect(otpauthUrl('a+b@x.mn', 'ABC')).toBe(
      'otpauth://totp/Sanhuu:a%2Bb%40x.mn?secret=ABC&issuer=Sanhuu&algorithm=SHA1&digits=6&period=30',
    );
  });
});
