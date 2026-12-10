import { describe, expect, it } from 'vitest';
import type { CompanyOverviewRow, DashboardTasks } from '@sanhuu/shared';
import { attentionScore, buildTaskBadges, filterRows, formatClosedPeriod, sortRows, subscriptionWarning } from './practice';

const noTasks: DashboardTasks = {
  draftJournalEntries: 0,
  draftInvoices: 0,
  draftCashDocuments: 0,
  newBankLines: 0,
  overdueInvoices: 0,
  openPastPeriods: 0,
  dueRecurringEntries: 0,
};

const row = (name: string, reg: string, tasks: Partial<DashboardTasks> | null, overdue = '0.00'): CompanyOverviewRow => ({
  company: { id: name, name, registrationNumber: reg, isVatPayer: false, role: 'owner' },
  subscription: null,
  metrics: tasks
    ? {
        cash: '0.00',
        receivable: { outstanding: '0.00', overdue },
        payable: { outstanding: '0.00', overdue: '0.00' },
        monthProfit: '0.00',
        tasks: { ...noTasks, ...tasks },
        lastClosedPeriod: null,
      }
    : null,
  error: tasks ? null : 'алдаа',
});

describe('attentionScore', () => {
  it('sums all task counts', () => {
    expect(attentionScore({ ...noTasks, draftJournalEntries: 2, draftInvoices: 1, draftCashDocuments: 1, newBankLines: 3, overdueInvoices: 1, openPastPeriods: 2, dueRecurringEntries: 1 })).toBe(11);
  });
  it('is 0 for null metrics', () => {
    expect(attentionScore(null)).toBe(0);
    expect(attentionScore(noTasks)).toBe(0);
  });
});

describe('buildTaskBadges', () => {
  it('returns nothing when no tasks', () => {
    expect(buildTaskBadges(noTasks)).toEqual([]);
    expect(buildTaskBadges(null)).toEqual([]);
  });
  it('merges drafts into one badge and routes to the right pages', () => {
    const b = buildTaskBadges({ ...noTasks, draftJournalEntries: 2, draftInvoices: 1, draftCashDocuments: 3, newBankLines: 4, overdueInvoices: 5, openPastPeriods: 6, dueRecurringEntries: 7 });
    expect(b.map((x) => [x.key, x.count, x.to])).toEqual([
      ['drafts', 6, '/journal?status=draft'],
      ['bankLines', 4, '/treasury/bank-statements'],
      ['overdueInvoices', 5, '/arap/receivables?overdue=true'],
      ['openPeriods', 6, '/periods'],
      ['recurring', 7, '/journal/recurring'],
    ]);
  });
  it('drafts route falls back to invoices then cash docs', () => {
    expect(buildTaskBadges({ ...noTasks, draftInvoices: 1 })[0]!.to).toBe('/sales/invoices?status=draft');
    expect(buildTaskBadges({ ...noTasks, draftCashDocuments: 1 })[0]!.to).toBe('/treasury/documents');
  });
});

describe('subscriptionWarning', () => {
  it('no subscription -> no warning', () => expect(subscriptionWarning(null)).toBe(false));
  it('warns on past_due/grace/read_only', () => {
    for (const status of ['past_due', 'grace', 'read_only'] as const) {
      expect(subscriptionWarning({ status, planName: 'x', daysLeft: 30 })).toBe(true);
    }
  });
  it('warns when <= 7 days left, not when 8+', () => {
    expect(subscriptionWarning({ status: 'active', planName: 'x', daysLeft: 7 })).toBe(true);
    expect(subscriptionWarning({ status: 'trialing', planName: 'x', daysLeft: 8 })).toBe(false);
    expect(subscriptionWarning({ status: 'active', planName: 'x', daysLeft: null })).toBe(false);
  });
});

describe('filterRows / sortRows', () => {
  const rows = [
    row('Бета ХХК', '2222222', { newBankLines: 1 }, '50.00'),
    row('Альфа ХХК', '1111111', { draftJournalEntries: 5, openPastPeriods: 2 }, '0.00'),
    row('Гамма ХХК', '3333333', null),
    row('Дельта ХХК', '4444444', { newBankLines: 1 }, '900.00'),
  ];
  it('filters by name or registration number, case-insensitive', () => {
    expect(filterRows(rows, 'альфа').map((r) => r.company.name)).toEqual(['Альфа ХХК']);
    expect(filterRows(rows, '3333').map((r) => r.company.name)).toEqual(['Гамма ХХК']);
    expect(filterRows(rows, '  ')).toHaveLength(4);
  });
  it('sorts by name', () => {
    expect(sortRows(rows, 'name').map((r) => r.company.name)).toEqual(['Альфа ХХК', 'Бета ХХК', 'Гамма ХХК', 'Дельта ХХК']);
  });
  it('sorts by attention desc with name tie-break; error rows last', () => {
    expect(sortRows(rows, 'attention').map((r) => r.company.name)).toEqual(['Альфа ХХК', 'Бета ХХК', 'Дельта ХХК', 'Гамма ХХК']);
  });
  it('sorts by overdue receivable desc', () => {
    expect(sortRows(rows, 'overdue').map((r) => r.company.name)).toEqual(['Дельта ХХК', 'Бета ХХК', 'Альфа ХХК', 'Гамма ХХК']);
  });
  it('does not mutate input', () => {
    const copy = [...rows];
    sortRows(rows, 'overdue');
    expect(rows).toEqual(copy);
  });
});

describe('formatClosedPeriod', () => {
  it('formats', () => {
    expect(formatClosedPeriod({ year: 2026, month: 10 })).toBe('2026-10');
    expect(formatClosedPeriod({ year: 2026, month: 3 })).toBe('2026-03');
    expect(formatClosedPeriod(null)).toBe('—');
  });
});
