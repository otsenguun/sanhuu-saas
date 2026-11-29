import { canWrite, daysLeft, lifecycleTransition, resolveState, type SubscriptionState } from './lifecycle';

const at = (iso: string) => new Date(iso);
const DAY = 24 * 60 * 60 * 1000;

describe('subscription lifecycle', () => {
  const now = at('2026-11-29T00:00:00Z');
  const state = (s: Partial<SubscriptionState>): SubscriptionState => ({
    status: 'active',
    currentPeriodEnd: null,
    graceEndsAt: null,
    ...s,
  });

  it.each(['trialing', 'active', 'past_due'] as const)('%s within its period is unchanged', (status) => {
    const s = state({ status, currentPeriodEnd: new Date(now.getTime() + DAY) });
    expect(lifecycleTransition(s, now)).toBeNull();
    expect(resolveState(s, now).status).toBe(status);
  });

  it.each(['trialing', 'active', 'past_due'] as const)('%s past its period end → grace for 7 days from the end', (status) => {
    const end = new Date(now.getTime() - 2 * DAY);
    expect(lifecycleTransition(state({ status, currentPeriodEnd: end }), now)).toEqual({
      status: 'grace',
      graceEndsAt: new Date(end.getTime() + 7 * DAY),
    });
  });

  it('expires exactly at the period end', () => {
    expect(lifecycleTransition(state({ currentPeriodEnd: now }), now)?.status).toBe('grace');
  });

  it('grace before its end is unchanged; at/after its end → read_only', () => {
    const end = new Date(now.getTime() + DAY);
    expect(lifecycleTransition(state({ status: 'grace', graceEndsAt: end }), now)).toBeNull();
    expect(lifecycleTransition(state({ status: 'grace', graceEndsAt: now }), now)).toEqual({
      status: 'read_only',
      graceEndsAt: now,
    });
  });

  it('jumps straight to read_only when the job lagged more than the grace period', () => {
    const end = new Date(now.getTime() - 10 * DAY);
    expect(lifecycleTransition(state({ status: 'active', currentPeriodEnd: end }), now)).toEqual({
      status: 'read_only',
      graceEndsAt: new Date(end.getTime() + 7 * DAY),
    });
  });

  it('grace without graceEndsAt gets one (7 days from now)', () => {
    expect(lifecycleTransition(state({ status: 'grace' }), now)).toEqual({
      status: 'grace',
      graceEndsAt: new Date(now.getTime() + 7 * DAY),
    });
  });

  it.each(['read_only', 'cancelled'] as const)('%s is terminal for the job (never deleted)', (status) => {
    expect(lifecycleTransition(state({ status, currentPeriodEnd: new Date(0) }), now)).toBeNull();
  });

  it('write permission and days left follow the resolved state', () => {
    expect(canWrite('trialing')).toBe(true);
    expect(canWrite('active')).toBe(true);
    expect(canWrite('past_due')).toBe(true);
    expect(canWrite('grace')).toBe(true);
    expect(canWrite('read_only')).toBe(false);
    expect(canWrite('cancelled')).toBe(false);

    expect(daysLeft(state({ status: 'trialing', currentPeriodEnd: new Date(now.getTime() + 29.5 * DAY) }), now)).toBe(30);
    expect(daysLeft(state({ status: 'grace', graceEndsAt: new Date(now.getTime() + 3 * DAY) }), now)).toBe(3);
    expect(daysLeft(state({ status: 'read_only' }), now)).toBe(0);
  });
});
