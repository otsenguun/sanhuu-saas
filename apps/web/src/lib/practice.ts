import Decimal from 'decimal.js';
import type { CompanyOverviewRow, DashboardTasks, SubscriptionStatus } from '@sanhuu/shared';

export type OverviewSort = 'name' | 'attention' | 'overdue';

export const OVERVIEW_SORT_LABEL: Record<OverviewSort, string> = {
  name: 'Нэрээр',
  attention: 'Анхаарах зүйлээр',
  overdue: 'Хэтэрсэн авлагаар',
};

export type TaskBadgeKey = 'drafts' | 'bankLines' | 'overdueInvoices' | 'openPeriods' | 'recurring';

export type TaskBadge = { key: TaskBadgeKey; label: string; count: number; to: string; title: string };

/** Нийт ажлын тоо ("анхаарах зүйл") */
export function attentionScore(tasks: DashboardTasks | null | undefined): number {
  if (!tasks) return 0;
  return (
    tasks.draftJournalEntries +
    tasks.draftInvoices +
    tasks.draftCashDocuments +
    tasks.newBankLines +
    tasks.overdueInvoices +
    tasks.openPastPeriods +
    tasks.dueRecurringEntries
  );
}

/** Тоо нь 0-ээс их badge-үүд. Ноорог = журнал + нэхэмжлэх + мөнгөн баримт (нэг badge). */
export function buildTaskBadges(tasks: DashboardTasks | null | undefined): TaskBadge[] {
  if (!tasks) return [];
  const out: TaskBadge[] = [];
  const drafts = tasks.draftJournalEntries + tasks.draftInvoices + tasks.draftCashDocuments;
  if (drafts > 0) {
    const to =
      tasks.draftJournalEntries > 0 ? '/journal?status=draft' : tasks.draftInvoices > 0 ? '/sales/invoices?status=draft' : '/treasury/documents';
    out.push({
      key: 'drafts',
      label: 'Ноорог',
      count: drafts,
      to,
      title: `Ноорог: журнал ${tasks.draftJournalEntries}, нэхэмжлэх ${tasks.draftInvoices}, мөнгөн баримт ${tasks.draftCashDocuments}`,
    });
  }
  if (tasks.newBankLines > 0)
    out.push({ key: 'bankLines', label: 'Банкны мөр', count: tasks.newBankLines, to: '/treasury/bank-statements', title: 'Бүртгээгүй банкны хуулгын мөр' });
  if (tasks.overdueInvoices > 0)
    out.push({ key: 'overdueInvoices', label: 'Хэтэрсэн нэхэмжлэх', count: tasks.overdueInvoices, to: '/arap/receivables?overdue=true', title: 'Хугацаа хэтэрсэн нэхэмжлэх' });
  if (tasks.openPastPeriods > 0)
    out.push({ key: 'openPeriods', label: 'Нээлттэй үе', count: tasks.openPastPeriods, to: '/periods', title: 'Хаагаагүй өмнөх тайлант үе' });
  if (tasks.dueRecurringEntries > 0)
    out.push({ key: 'recurring', label: 'Давтагдах', count: tasks.dueRecurringEntries, to: '/journal/recurring', title: 'Хугацаа болсон давтагдах бичилт' });
  return out;
}

const WARN_STATUSES: SubscriptionStatus[] = ['past_due', 'grace', 'read_only'];

/** ≤ 7 хоног үлдсэн эсвэл past_due/grace/read_only (cancelled-г мөн анхааруулна) бол true */
export function subscriptionWarning(sub: CompanyOverviewRow['subscription']): boolean {
  if (!sub) return false;
  if (WARN_STATUSES.includes(sub.status) || sub.status === 'cancelled') return true;
  return sub.daysLeft !== null && sub.daysLeft <= 7;
}

export function filterRows(rows: CompanyOverviewRow[], search: string): CompanyOverviewRow[] {
  const q = search.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => r.company.name.toLowerCase().includes(q) || r.company.registrationNumber.toLowerCase().includes(q));
}

const overdueOf = (r: CompanyOverviewRow) => new Decimal(r.metrics?.receivable.overdue ?? 0);
const byName = (a: CompanyOverviewRow, b: CompanyOverviewRow) => a.company.name.localeCompare(b.company.name, 'mn');

/** Шинэ массив буцаана (оролтыг өөрчлөхгүй). Тэнцүү үед нэрээр. */
export function sortRows(rows: CompanyOverviewRow[], sort: OverviewSort): CompanyOverviewRow[] {
  const copy = [...rows];
  if (sort === 'attention') {
    return copy.sort((a, b) => attentionScore(b.metrics?.tasks) - attentionScore(a.metrics?.tasks) || byName(a, b));
  }
  if (sort === 'overdue') {
    return copy.sort((a, b) => overdueOf(b).comparedTo(overdueOf(a)) || byName(a, b));
  }
  return copy.sort(byName);
}

export const isPositive = (v: string): boolean => new Decimal(v).gt(0);
export const isNegative = (v: string): boolean => new Decimal(v).lt(0);

/** { year: 2026, month: 10 } -> "2026-10" */
export function formatClosedPeriod(p: { year: number; month: number } | null | undefined): string {
  return p ? `${p.year}-${String(p.month).padStart(2, '0')}` : '—';
}
