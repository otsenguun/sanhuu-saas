import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * QPay callback URL-ийн token: HMAC-SHA256(BILLING_CALLBACK_SECRET, "qpay-callback:<invoiceId>"), base64url.
 * Callback body-д итгэдэггүй (payment/check-ээр баталгаажуулна) — token нь зөвхөн гаднаас дур мэдэн
 * дуудаж QPay руу хүсэлт үүсгэхээс хамгаална.
 */
export function signCallbackToken(secret: string, invoiceId: string): string {
  return createHmac('sha256', secret).update(`qpay-callback:${invoiceId.toLowerCase()}`).digest('base64url');
}

/** Тогтмол хугацаат харьцуулалт. Хоосон/буруу төрөл → false. */
export function verifyCallbackToken(secret: string, invoiceId: unknown, token: unknown): boolean {
  if (!secret || typeof invoiceId !== 'string' || typeof token !== 'string' || !invoiceId || !token) return false;
  const expected = Buffer.from(signCallbackToken(secret, invoiceId));
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
