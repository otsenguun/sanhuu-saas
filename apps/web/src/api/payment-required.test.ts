import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUBSCRIPTION_READ_ONLY_MESSAGE } from '@sanhuu/shared';
import { createHttpApi } from './http';
import { companyStore, subscriptionEvents, tokenStore } from './session';
import { ApiRequestError, PaymentRequiredError, createApiError, isPaymentRequired } from './errors';

describe('402 Payment Required mapping', () => {
  let events: number;
  let unsubscribe: () => void;

  beforeEach(() => {
    tokenStore.set('tok');
    companyStore.set('cid');
    events = 0;
    unsubscribe = subscriptionEvents.onPaymentRequired(() => events++);
  });
  afterEach(() => {
    unsubscribe();
    vi.unstubAllGlobals();
  });

  it('maps a 402 response to PaymentRequiredError and emits the global event', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify({ statusCode: 402, message: SUBSCRIPTION_READ_ONLY_MESSAGE }), {
          status: 402,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const api = createHttpApi('/api');
    const err = await api
      .createPartner({ type: 'organization', name: 'Тест', isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(PaymentRequiredError);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect((err as ApiRequestError).status).toBe(402);
    expect((err as ApiRequestError).message).toBe(SUBSCRIPTION_READ_ONLY_MESSAGE);
    expect(isPaymentRequired(err)).toBe(true);
    expect(events).toBe(1);
  });

  it('uses the contract message when the 402 body is not JSON; other statuses stay plain', async () => {
    vi.stubGlobal('fetch', async () => new Response('Payment Required', { status: 402 }));
    const err = await createHttpApi('/api')
      .saveOpeningBalances({ lines: [] })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((err as ApiRequestError).message).toBe(SUBSCRIPTION_READ_ONLY_MESSAGE);
    expect(events).toBe(1);

    expect(createApiError(409, 'x')).not.toBeInstanceOf(PaymentRequiredError);
    expect(isPaymentRequired(createApiError(403, 'x'))).toBe(false);
  });

  it('calls billing and statements endpoints with the tenant header', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const api = createHttpApi('/api');
    await api.getFinancialPosition({ date: '2026-12-31' });
    await api.getIncomeStatement({ from: '2026-01-01', to: '2026-12-31' });
    await api.updateAccountMapping('a1', { lineCode: 'BS_CASH' });
    await api.getBillingInvoiceStatus('i1');
    await api.listBillingPlans();
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'GET /api/statements/financial-position?date=2026-12-31',
      'GET /api/statements/income?from=2026-01-01&to=2026-12-31',
      'PUT /api/statements/account-mapping/a1',
      'GET /api/billing/invoices/i1/status',
      'GET /api/billing/plans',
    ]);
    expect((calls[0].init.headers as Record<string, string>)['X-Company-Id']).toBe('cid');
    expect((calls[4].init.headers as Record<string, string>)['X-Company-Id']).toBeUndefined();
  });
});
