import { signCallbackToken, verifyCallbackToken } from './callback-token';

describe('QPay callback HMAC token', () => {
  const secret = 'billing-callback-secret-0123456789';
  const invoiceId = '0b6f7c1e-3a52-4d0f-9a9c-1f2e3d4c5b6a';

  it('is deterministic, url-safe and verifies', () => {
    const token = signCallbackToken(secret, invoiceId);
    expect(token).toBe(signCallbackToken(secret, invoiceId));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verifyCallbackToken(secret, invoiceId, token)).toBe(true);
    // uuid-ийн том/жижиг үсэг ялгахгүй
    expect(verifyCallbackToken(secret, invoiceId.toUpperCase(), token)).toBe(true);
  });

  it('rejects another invoice, another secret, tampering and junk input', () => {
    const token = signCallbackToken(secret, invoiceId);
    const other = '1b6f7c1e-3a52-4d0f-9a9c-1f2e3d4c5b6a';
    expect(verifyCallbackToken(secret, other, token)).toBe(false);
    expect(verifyCallbackToken('another-secret-0123456789abcdef', invoiceId, token)).toBe(false);
    expect(verifyCallbackToken(secret, invoiceId, `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`)).toBe(false);
    expect(verifyCallbackToken(secret, invoiceId, token.slice(1))).toBe(false);
    expect(verifyCallbackToken(secret, invoiceId, '')).toBe(false);
    expect(verifyCallbackToken(secret, invoiceId, undefined)).toBe(false);
    expect(verifyCallbackToken(secret, invoiceId, [token])).toBe(false);
    expect(verifyCallbackToken(secret, undefined, token)).toBe(false);
    expect(verifyCallbackToken('', invoiceId, token)).toBe(false);
  });
});
