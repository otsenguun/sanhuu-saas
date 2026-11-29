import { GRACE_DAYS, type SubscriptionStatus } from '@sanhuu/shared';
import { addDays, daysUntil } from './period';

/** Хугацаа нь гүйж буй төлөвүүд (currentPeriodEnd хүрэхэд grace руу орно) */
export const RUNNING_STATUSES: readonly SubscriptionStatus[] = ['trialing', 'active', 'past_due'];
/** Бичих хориглогдох төлөвүүд */
export const BLOCKED_STATUSES: readonly SubscriptionStatus[] = ['read_only', 'cancelled'];

export interface SubscriptionState {
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
}

/**
 * Огнооноос хамаарах бодит төлөв (job хоцорсон ч зөв харуулна):
 *   trialing/active/past_due + currentPeriodEnd <= now → grace (graceEndsAt = currentPeriodEnd + 7 хоног)
 *   grace + graceEndsAt <= now → read_only
 * Job удаан ажиллаагүй бол нэг дор read_only хүртэл шилжинэ. read_only/cancelled хэвээр (өгөгдөл устгахгүй).
 */
export function resolveState(s: SubscriptionState, now: Date): SubscriptionState {
  let { status, graceEndsAt } = s;
  const t = now.getTime();
  if (RUNNING_STATUSES.includes(status) && s.currentPeriodEnd && s.currentPeriodEnd.getTime() <= t) {
    status = 'grace';
    graceEndsAt = addDays(s.currentPeriodEnd, GRACE_DAYS);
  }
  if (status === 'grace') {
    graceEndsAt ??= addDays(now, GRACE_DAYS);
    if (graceEndsAt.getTime() <= t) status = 'read_only';
  }
  return { status, currentPeriodEnd: s.currentPeriodEnd, graceEndsAt };
}

/** Lifecycle job-д: хадгалах шаардлагатай шилжилт, эсвэл өөрчлөлтгүй бол null */
export function lifecycleTransition(
  s: SubscriptionState,
  now: Date,
): { status: SubscriptionStatus; graceEndsAt: Date | null } | null {
  const next = resolveState(s, now);
  const sameGrace = (next.graceEndsAt?.getTime() ?? null) === (s.graceEndsAt?.getTime() ?? null);
  if (next.status === s.status && sameGrace) return null;
  return { status: next.status, graceEndsAt: next.graceEndsAt };
}

export const canWrite = (status: SubscriptionStatus): boolean => !BLOCKED_STATUSES.includes(status);

/** Үлдсэн хоног: гүйж буй → currentPeriodEnd хүртэл, grace → graceEndsAt хүртэл, бусад → 0 */
export function daysLeft(s: SubscriptionState, now: Date): number {
  if (RUNNING_STATUSES.includes(s.status)) return daysUntil(s.currentPeriodEnd, now);
  if (s.status === 'grace') return daysUntil(s.graceEndsAt, now);
  return 0;
}
