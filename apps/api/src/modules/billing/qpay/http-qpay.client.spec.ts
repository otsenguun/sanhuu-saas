import { Logger } from '@nestjs/common';
import { expiryOf, HttpQpayClient, mapInvoiceResponse, mapPaymentCheck } from './http-qpay.client';
import { QpayError } from './qpay.client';

const BASE = 'https://qpay.test';
const CFG = { baseUrl: BASE, username: 'MERCHANT', password: 'super-secret-pw', invoiceCode: 'INV_CODE' };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('HttpQpayClient', () => {
  let fetchSpy: jest.SpyInstance;
  let logs: string[];
  let client: HttpQpayClient;
  let now: number;

  beforeEach(() => {
    logs = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      });
    }
    fetchSpy = jest.spyOn(globalThis, 'fetch');
    now = Date.UTC(2026, 10, 29);
    client = new HttpQpayClient();
    client.configProvider = () => CFG;
    client.now = () => now;
  });
  afterEach(() => jest.restoreAllMocks());

  const calls = () => fetchSpy.mock.calls.map(([url, init]: [string, RequestInit]) => ({ url, init }));
  const authOf = (init: RequestInit) => (init.headers as Record<string, string>).authorization;

  const tokenResponse = (access: string, ttlSec = 3600, refresh = `r-${access}`) =>
    json({
      token_type: 'bearer',
      access_token: access,
      expires_in: Math.floor(now / 1000) + ttlSec, // QPay: unix timestamp
      refresh_token: refresh,
      refresh_expires_in: Math.floor(now / 1000) + 2 * ttlSec,
    });

  const invoiceResponse = () =>
    json({
      invoice_id: 'qpay-inv-1',
      qr_text: 'QR-TEXT',
      qr_image: 'iVBORw0KGgo=',
      qPay_shortUrl: 'https://s.qpay.mn/x',
      urls: [{ name: 'Khan bank', description: 'Хаан банк', logo: 'https://l/k.png', link: 'khanbank://q?x' }, { bad: 1 }],
    });

  it('authenticates with basic auth, creates an invoice with the documented fields, and caches the token', async () => {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('A1'))
      .mockResolvedValueOnce(invoiceResponse())
      .mockResolvedValueOnce(json({ count: 0, paid_amount: 0, rows: [] }));

    const inv = await client.createInvoice({
      senderInvoiceNo: 'our-id',
      receiverCode: 'terminal',
      description: 'Бизнес багц',
      amount: '99000.00',
      callbackUrl: 'https://api.test/api/billing/qpay/callback?invoice=x&token=y',
    });
    expect(inv).toEqual({
      invoiceId: 'qpay-inv-1',
      qrText: 'QR-TEXT',
      qrImage: 'iVBORw0KGgo=',
      paymentUrl: 'https://s.qpay.mn/x',
      deeplinks: [{ name: 'Khan bank', description: 'Хаан банк', logo: 'https://l/k.png', link: 'khanbank://q?x' }],
    });
    await client.checkPayment('qpay-inv-1');

    const [auth, create, check] = calls();
    expect(auth.url).toBe(`${BASE}/v2/auth/token`);
    expect(authOf(auth.init)).toBe(`Basic ${Buffer.from('MERCHANT:super-secret-pw').toString('base64')}`);
    expect(create.url).toBe(`${BASE}/v2/invoice`);
    expect(authOf(create.init)).toBe('Bearer A1');
    expect(JSON.parse(create.init.body as string)).toEqual({
      invoice_code: 'INV_CODE',
      sender_invoice_no: 'our-id',
      invoice_receiver_code: 'terminal',
      invoice_description: 'Бизнес багц',
      amount: 99000,
      callback_url: 'https://api.test/api/billing/qpay/callback?invoice=x&token=y',
    });
    expect(check.url).toBe(`${BASE}/v2/payment/check`);
    expect(authOf(check.init)).toBe('Bearer A1'); // cached
    expect(JSON.parse(check.init.body as string)).toMatchObject({ object_type: 'INVOICE', object_id: 'qpay-inv-1' });
    expect(create.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('refreshes an expiring token with the refresh token', async () => {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('A1', 600))
      .mockResolvedValueOnce(json({ count: 0, rows: [] }))
      .mockResolvedValueOnce(tokenResponse('A2'))
      .mockResolvedValueOnce(json({ count: 0, rows: [] }));
    await client.checkPayment('i');
    now += 590_000; // 60s нөөцөөс дотогш орлоо
    await client.checkPayment('i');
    const c = calls();
    expect(c[2].url).toBe(`${BASE}/v2/auth/refresh`);
    expect(authOf(c[2].init)).toBe('Bearer r-A1');
    expect(authOf(c[3].init)).toBe('Bearer A2');
  });

  it('falls back to basic auth when refresh fails, and retries once on 401', async () => {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('A1', 600))
      .mockResolvedValueOnce(json({ count: 0, rows: [] }))
      .mockResolvedValueOnce(json({ error: 'invalid_grant' }, 400)) // refresh fails
      .mockResolvedValueOnce(tokenResponse('A2'))
      .mockResolvedValueOnce(json({ error: 'expired' }, 401)) // server revoked the token
      .mockResolvedValueOnce(tokenResponse('A3'))
      .mockResolvedValueOnce(json({ count: 0, rows: [] }));
    await client.checkPayment('i');
    now += 590_000;
    await client.checkPayment('i');
    const urls = calls().map((c) => c.url.replace(BASE, ''));
    expect(urls).toEqual([
      '/v2/auth/token',
      '/v2/payment/check',
      '/v2/auth/refresh',
      '/v2/auth/token',
      '/v2/payment/check',
      '/v2/auth/token',
      '/v2/payment/check',
    ]);
    expect(authOf(calls()[6].init)).toBe('Bearer A3');
  });

  it('shares one token request between concurrent calls', async () => {
    fetchSpy.mockImplementation(async (url: string) =>
      url.endsWith('/v2/auth/token') ? tokenResponse('A1') : json({ count: 0, rows: [] }),
    );
    await Promise.all([client.checkPayment('a'), client.checkPayment('b'), client.checkPayment('c')]);
    expect(calls().filter((c) => c.url.endsWith('/v2/auth/token'))).toHaveLength(1);
  });

  it('maps failures to Mongolian QpayErrors and never logs secrets', async () => {
    fetchSpy.mockResolvedValueOnce(json({ error: 'NO_CREDENTIALS' }, 401));
    await expect(client.checkPayment('i')).rejects.toMatchObject({ kind: 'auth_failed' });

    fetchSpy.mockResolvedValueOnce(tokenResponse('SECRET_ACCESS')).mockResolvedValueOnce(
      json({ error: 'INVOICE_CODE_INVALID', message: 'bad' }, 400),
    );
    const err = await client
      .createInvoice({ senderInvoiceNo: 'x', receiverCode: 't', description: 'd', amount: '1', callbackUrl: 'u' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QpayError);
    expect((err as QpayError).kind).toBe('rejected');
    expect((err as QpayError).message).toMatch(/QPay хүсэлтийг хүлээж авсангүй \(HTTP 400\)/);

    fetchSpy.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(client.checkPayment('i')).rejects.toMatchObject({ kind: 'unavailable', message: expect.stringMatching(/холбогдож чадсангүй/) });

    const joined = logs.join('\n');
    expect(joined).toMatch(/INVOICE_CODE_INVALID/);
    for (const secret of ['super-secret-pw', 'SECRET_ACCESS', Buffer.from('MERCHANT:super-secret-pw').toString('base64')]) {
      expect(joined).not.toContain(secret);
    }
  });

  it('times out', async () => {
    client.timeoutMs = 20;
    fetchSpy.mockImplementation(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    await expect(client.checkPayment('i')).rejects.toMatchObject({ kind: 'unavailable', message: expect.stringMatching(/хугацаа хэтэрлээ/) });
  });

  it('reports not configured without calling QPay', async () => {
    client.configProvider = () => null;
    await expect(client.checkPayment('i')).rejects.toMatchObject({ kind: 'not_configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('QPay response mapping', () => {
  it('parses payment/check rows defensively', () => {
    expect(
      mapPaymentCheck({
        count: 3,
        paid_amount: 99000,
        rows: [
          { payment_id: 123, payment_status: 'paid', payment_amount: '99000.00', payment_currency: 'MNT', payment_date: '2026-11-29T10:00:00Z' },
          { payment_id: 'p2', payment_status: 'FAILED', payment_amount: 5 },
          { payment_status: 'PAID', payment_amount: 1 },
          { payment_id: 'p3', payment_status: 'PAID', payment_amount: 'abc' },
        ],
      }),
    ).toEqual({
      count: 3,
      rows: [
        {
          paymentId: '123',
          status: 'PAID',
          amount: '99000.00',
          currency: 'MNT',
          paidAt: '2026-11-29T10:00:00Z',
          raw: expect.objectContaining({ payment_id: 123 }),
        },
        { paymentId: 'p2', status: 'FAILED', amount: '5.00', currency: 'MNT', paidAt: null, raw: expect.anything() },
      ],
    });
    expect(() => mapPaymentCheck('oops')).toThrow(QpayError);
    expect(() => mapInvoiceResponse({ qr_text: 'x' })).toThrow(QpayError);
  });

  it('interprets expires_in as a unix timestamp or a duration', () => {
    const now = Date.UTC(2026, 10, 29);
    expect(expiryOf(1_800_000_000, now, 0)).toBe(1_800_000_000_000);
    expect(expiryOf(3600, now, 0)).toBe(now + 3_600_000);
    expect(expiryOf('junk', now, 5)).toBe(now + 5);
  });
});
