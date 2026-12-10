import { mapLimit, overviewSubscription } from './overview.domain';

describe('overview domain', () => {
  it('mapLimit keeps order and never exceeds the concurrency limit', async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([5, 1, 4, 2, 3, 6, 0], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, n));
      running--;
      return n * 2;
    });
    expect(out).toEqual([10, 2, 8, 4, 6, 12, 0]);
    expect(peak).toBe(3);
  });

  it('mapLimit handles empty input and limit < 1', async () => {
    expect(await mapLimit([], 4, async (x: number) => x)).toEqual([]);
    expect(await mapLimit([1, 2], 0, async (x) => x + 1)).toEqual([2, 3]);
  });

  it('mapLimit propagates a rejection', async () => {
    await expect(
      mapLimit([1, 2, 3], 2, async (n) => {
        if (n === 2) throw new Error('boom');
        return n;
      }),
    ).rejects.toThrow('boom');
  });

  it('overviewSubscription maps status, plan name and daysLeft; null without a subscription', () => {
    expect(overviewSubscription({ subscription: null, daysLeft: null })).toBeNull();
    const sub = { status: 'grace', plan: { name: 'Бизнес' } } as never;
    expect(overviewSubscription({ subscription: sub, daysLeft: 3 })).toEqual({ status: 'grace', planName: 'Бизнес', daysLeft: 3 });
  });
});
