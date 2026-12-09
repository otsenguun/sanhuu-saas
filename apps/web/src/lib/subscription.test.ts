import { describe, expect, it } from 'vitest';
import type { CompanySubscription, SubscriptionInfo, SubscriptionStatus } from '@sanhuu/shared';
import { MOCK_PLANS } from '@/api/mock/billing-logic';
import { qrImageSrc, subscriptionBadgeState, yearlySavings } from './subscription';

const info = (status: SubscriptionStatus, daysLeft: number | null, canWrite = true): SubscriptionInfo => ({
  modules: null,
  subscription: {
    id: '00000000-0000-4000-8000-000000000001',
    status,
    plan: MOCK_PLANS[1],
    period: status === 'trialing' ? null : 'monthly',
    currentPeriodStart: '2026-11-01T00:00:00.000Z',
    currentPeriodEnd: '2026-12-01T00:00:00.000Z',
    trialEndsAt: null,
    graceEndsAt: null,
  } satisfies CompanySubscription,
  canWrite,
  daysLeft,
});

describe('subscriptionBadgeState', () => {
  it('returns null without a subscription', () => {
    expect(subscriptionBadgeState(undefined)).toBeNull();
    expect(subscriptionBadgeState({ subscription: null, canWrite: true, daysLeft: null, modules: null })).toBeNull();
  });

  it('shows trial/active with days left, warning tone in the last 7 days', () => {
    expect(subscriptionBadgeState(info('trialing', 20))).toMatchObject({ label: 'Туршилт · 20 хоног үлдсэн', tone: 'blue', warning: false });
    expect(subscriptionBadgeState(info('active', 8))).toMatchObject({ tone: 'green', warning: false });
    expect(subscriptionBadgeState(info('active', 7))).toMatchObject({ label: 'Идэвхтэй · 7 хоног үлдсэн', tone: 'amber', warning: true });
    expect(subscriptionBadgeState(info('trialing', 1))).toMatchObject({ tone: 'amber', warning: true, readOnly: false });
  });

  it('warns in grace/past_due and marks read_only/cancelled as read-only', () => {
    expect(subscriptionBadgeState(info('grace', 3))).toMatchObject({ label: 'Нэмэлт хугацаа · 3 хоног үлдсэн', tone: 'amber', warning: true });
    expect(subscriptionBadgeState(info('past_due', 2))).toMatchObject({ tone: 'amber', warning: true, readOnly: false });
    expect(subscriptionBadgeState(info('read_only', 0, false))).toMatchObject({ label: 'Зөвхөн унших', tone: 'red', readOnly: true });
    expect(subscriptionBadgeState(info('cancelled', 0, false))).toMatchObject({ tone: 'red', readOnly: true });
  });
});

describe('billing helpers', () => {
  it('computes yearly savings with decimal arithmetic', () => {
    expect(yearlySavings({ monthlyPrice: '49000.00', yearlyPrice: '490000.00' })).toEqual({ amount: '98000.00', percent: 17 });
    expect(yearlySavings({ monthlyPrice: '10.00', yearlyPrice: '200.00' })).toEqual({ amount: '0.00', percent: 0 });
  });

  it('builds a QR data URL (PNG by contract, SVG sniffed for mock)', () => {
    expect(qrImageSrc(null)).toBeNull();
    expect(qrImageSrc('iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(qrImageSrc(btoa('<svg/>'))).toMatch(/^data:image\/svg\+xml;base64,/);
  });
});

import { billingReceiptBadge, canViewBillingReceipt } from './subscription';

describe('billing receipt helpers', () => {
  const base = { type: null, ddtd: null, lottery: null, qrData: null, issuedAt: null, error: null };
  it('maps status to label/tone', () => {
    expect(billingReceiptBadge(null)).toBeNull();
    expect(billingReceiptBadge({ ...base, status: 'pending' })).toEqual({ label: 'Илгээж байна', tone: 'amber' });
    expect(billingReceiptBadge({ ...base, status: 'issued' })?.tone).toBe('green');
    expect(billingReceiptBadge({ ...base, status: 'failed' })?.label).toBe('Алдаатай');
    expect(billingReceiptBadge({ ...base, status: 'disabled' })?.label).toBe('Баримтгүй');
  });
  it('only issued receipts are viewable', () => {
    expect(canViewBillingReceipt({ ...base, status: 'issued' })).toBe(true);
    expect(canViewBillingReceipt({ ...base, status: 'failed' })).toBe(false);
    expect(canViewBillingReceipt(null)).toBe(false);
  });
});
