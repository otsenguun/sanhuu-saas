import type { CompanyOverviewRow, SubscriptionInfo } from '@sanhuu/shared';

/** Элементүүдийг дарааллыг хадгалан, нэгэн зэрэг хамгийн ихдээ `limit` ажлаар боловсруулна (DB pool-ыг шавхахгүй). */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

/** SubscriptionInfo → мөрийн subscription (daysLeft нь SubscriptionInfo-той ижил); захиалгагүй → null */
export function overviewSubscription(info: Pick<SubscriptionInfo, 'subscription' | 'daysLeft'>): CompanyOverviewRow['subscription'] {
  if (!info.subscription) return null;
  return { status: info.subscription.status, planName: info.subscription.plan.name, daysLeft: info.daysLeft };
}
