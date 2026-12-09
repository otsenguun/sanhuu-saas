import { describe, expect, it } from 'vitest';
import { adminAccess, planAmount, summarizeAdminMeta, validateManualPayment, type ManualPaymentForm } from './admin';

describe('adminAccess', () => {
  it('loading until me arrives', () => expect(adminAccess(undefined)).toBe('loading'));
  it('denies non-admin even with 2FA', () => expect(adminAccess({ isPlatformAdmin: false, mfaEnabled: true })).toBe('denied'));
  it('requires 2FA for admin', () => expect(adminAccess({ isPlatformAdmin: true, mfaEnabled: false })).toBe('needs-mfa'));
  it('allows admin with 2FA', () => expect(adminAccess({ isPlatformAdmin: true, mfaEnabled: true })).toBe('ok'));
});

describe('manual payment form', () => {
  const base: ManualPaymentForm = { planCode: 'business', period: 'monthly', amount: '99000', paidAt: '2026-12-01', reference: ' TRX-1001 ', note: ' ' };
  it('prefills amount from the plan price', () => {
    const plan = { monthlyPrice: '99000.00', yearlyPrice: '990000.00' };
    expect(planAmount(plan, 'monthly')).toBe('99000.00');
    expect(planAmount(plan, 'yearly')).toBe('990000.00');
    expect(planAmount(undefined, 'yearly')).toBe('');
  });
  it('maps a valid form to the API input', () => {
    const r = validateManualPayment(base);
    expect(r.ok && r.input).toEqual({ planCode: 'business', period: 'monthly', amount: '99000.00', paidAt: '2026-12-01', reference: 'TRX-1001', note: '' });
  });
  it('rejects zero amount, short reference and bad date', () => {
    const r = validateManualPayment({ ...base, amount: '0', reference: 'ab', paidAt: '' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['amount', 'paidAt', 'reference']);
  });
});

describe('summarizeAdminMeta', () => {
  it('keeps scalar values only', () => {
    expect(summarizeAdminMeta({ days: 30, reason: 'x', before: { a: 1 }, none: null })).toBe('days: 30 · reason: x');
    expect(summarizeAdminMeta(null)).toBe('');
  });
});
