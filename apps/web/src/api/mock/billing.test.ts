import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { DAY_MS } from './billing-logic';
import { companyStore, subscriptionEvents, tokenStore } from '../session';
import { ApiRequestError, PaymentRequiredError } from '../errors';
import type { ApiClient } from '../client';

const T0 = new Date('2026-11-30T00:00:00.000Z');

const errorOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e,
  );

describe('mock billing', () => {
  let api: ApiClient;
  let now: Date;
  let events = 0;
  let unsubscribe: () => void;

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    now = T0;
    events = 0;
    unsubscribe = subscriptionEvents.onPaymentRequired(() => events++);
    api = createMockApi({ latency: [0, 0], persist: false, now: () => now, payDelayMs: 1000 });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    const c = await api.createCompany({
      name: 'Төлбөр Тест ХХК',
      registrationNumber: '6100001',
      isVatPayer: false,
      fiscalYearStartMonth: 1,
      startYear: 2026,
    });
    companyStore.set(c.id);
  });
  afterEach(() => unsubscribe());

  it('starts a 30-day business trial on company creation', async () => {
    const info = await api.getSubscription();
    expect(info).toMatchObject({ canWrite: true, daysLeft: 30 });
    expect(info.subscription).toMatchObject({ status: 'trialing', period: null });
    expect(info.subscription!.plan.code).toBe('business');
    expect(info.subscription!.trialEndsAt).toBe(new Date(T0.getTime() + 30 * DAY_MS).toISOString());
  });

  it('checkout returns QR + deeplinks, reuses the pending invoice, turns paid on polling and extends the period', async () => {
    const inv = await api.checkout({ planCode: 'starter', period: 'monthly' });
    expect(inv).toMatchObject({ status: 'pending', planCode: 'starter', amount: '49000.00', number: 'ТН-2026-000001' });
    expect(inv.qrImage).toBeTruthy();
    expect(inv.deeplinks.length).toBeGreaterThan(0);
    expect((await api.checkout({ planCode: 'starter', period: 'monthly' })).id).toBe(inv.id);
    await expect(api.checkout({ planCode: 'nope', period: 'monthly' })).rejects.toMatchObject({ status: 404 });

    expect((await api.getBillingInvoiceStatus(inv.id)).status).toBe('pending');
    now = new Date(T0.getTime() + 2000);
    const paid = await api.getBillingInvoiceStatus(inv.id);
    expect(paid.status).toBe('paid');
    expect(paid.paidAt).toBe(now.toISOString());

    const info = await api.getSubscription();
    expect(info.subscription).toMatchObject({ status: 'active', period: 'monthly' });
    expect(info.subscription!.plan.code).toBe('starter');
    // Туршилтын үлдсэн хоног хадгалагдана: trialEnd (12-30) + 1 сар
    expect(info.subscription!.currentPeriodEnd).toBe('2027-01-30T00:00:00.000Z');
    expect((await api.listBillingInvoices())[0]).toMatchObject({ id: inv.id, status: 'paid' });
  });

  it('expires a pending invoice after its TTL when unpaid', async () => {
    api = createMockApi({ latency: [0, 0], persist: false, now: () => now, payDelayMs: 60 * 60 * 1000 });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
    const inv = await api.checkout({ planCode: 'office', period: 'yearly' });
    now = new Date(T0.getTime() + 20 * 60 * 1000);
    expect((await api.getBillingInvoiceStatus(inv.id)).status).toBe('expired');
  });

  it('moves trial → grace → read_only and then blocks writes with 402 (billing stays open)', async () => {
    now = new Date(T0.getTime() + 31 * DAY_MS);
    let info = await api.getSubscription();
    expect(info.subscription!.status).toBe('grace');
    expect(info).toMatchObject({ canWrite: true, daysLeft: 6 });

    now = new Date(T0.getTime() + 38 * DAY_MS);
    info = await api.getSubscription();
    expect(info.subscription!.status).toBe('read_only');
    expect(info).toMatchObject({ canWrite: false, daysLeft: 0 });

    const err = await errorOf(api.createPartner({ type: 'organization', name: 'Шинэ', isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] }));
    expect(err).toBeInstanceOf(PaymentRequiredError);
    expect((err as ApiRequestError).status).toBe(402);
    expect(events).toBe(1);
    // Унших хүсэлт нээлттэй
    await expect(api.listAccounts()).resolves.toBeInstanceOf(Array);
    // Төлбөр төлөх нээлттэй → төлөгдмөгц бичих эрх сэргэнэ
    const inv = await api.checkout({ planCode: 'business', period: 'yearly' });
    now = new Date(now.getTime() + 2000);
    await api.getBillingInvoiceStatus(inv.id);
    info = await api.getSubscription();
    expect(info).toMatchObject({ canWrite: true });
    expect(info.subscription!.status).toBe('active');
  });

  it('seeded accountant company is read-only and non-owners cannot checkout', async () => {
    const second = (await api.listCompanies()).find((c) => c.role === 'accountant')!;
    companyStore.set(second.id);
    expect((await api.getSubscription()).canWrite).toBe(false);
    const err = await errorOf(api.createAccount({ code: '9999', name: 'Тест данс', type: 'asset', isGroup: false, partnerLedger: null }));
    expect((err as ApiRequestError).status).toBe(402);
    await expect(api.checkout({ planCode: 'starter', period: 'monthly' })).rejects.toMatchObject({ status: 403 });
    await expect(api.listBillingInvoices()).rejects.toMatchObject({ status: 403 });
  });
});
