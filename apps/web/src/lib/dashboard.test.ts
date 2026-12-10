import { describe, expect, it } from 'vitest';
import { barShare, buildTasks, chartScale, compactMoney, deltaPercent, formatDelta } from './dashboard';

const zero = { draftJournalEntries: 0, draftInvoices: 0, draftCashDocuments: 0, newBankLines: 0, overdueInvoices: 0, openPastPeriods: 0, dueRecurringEntries: 0 };

describe('deltaPercent', () => {
  it('өсөлт, бууралт', () => {
    expect(deltaPercent('150.00', '100.00')).toBe(50);
    expect(deltaPercent('50.00', '100.00')).toBe(-50);
  });
  it('өмнөх 0 бол null', () => expect(deltaPercent('10.00', '0.00')).toBeNull());
  it('сөрөг суурьтай бол хувь биш (null)', () => expect(deltaPercent('100.00', '-100.00')).toBeNull());
  it('формат', () => {
    expect(formatDelta(null)).toBe('—');
    expect(formatDelta(12.5)).toContain('+12');
  });
});

describe('chartScale', () => {
  it('0-ийг агуулж, tick-үүд тэнцүү алхамтай', () => {
    const s = chartScale([120, 480, 90]);
    expect(s.min).toBe(0);
    expect(s.max).toBeGreaterThanOrEqual(480);
    expect(s.ticks[0]).toBe(0);
  });
  it('сөрөг утга', () => {
    const s = chartScale([-250, 400]);
    expect(s.min).toBeLessThanOrEqual(-250);
    expect(s.ticks).toContain(0);
  });
  it('бүгд 0', () => expect(chartScale([0, 0]).max).toBe(1));
});

describe('compactMoney / barShare', () => {
  it('товчилно', () => {
    expect(compactMoney(2_500_000)).toContain('сая');
    expect(compactMoney(-3000)).toContain('-');
  });
  it('хувь', () => {
    expect(barShare('50.00', '200.00')).toBe(25);
    expect(barShare('5.00', '0.00')).toBe(0);
  });
});

describe('buildTasks', () => {
  it('хоосон', () => expect(buildTasks(zero)).toEqual([]));
  it('зөвхөн 0-ээс их, холбоостой', () => {
    const t = buildTasks({ ...zero, draftJournalEntries: 3, overdueInvoices: 2 });
    expect(t.map((x) => x.key)).toEqual(['draftJournalEntries', 'overdueInvoices']);
    expect(t[0]).toMatchObject({ count: 3, to: '/journal?status=draft' });
    expect(t[1]!.to).toBe('/arap/receivables?overdue=true');
    expect(buildTasks({ ...zero, dueRecurringEntries: 2 })[0]).toMatchObject({ count: 2, to: '/journal/recurring' });
  });
});
