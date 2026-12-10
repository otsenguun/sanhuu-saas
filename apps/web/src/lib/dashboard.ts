import Decimal from 'decimal.js';
import type { DashboardData } from '@sanhuu/shared';
import { monthName } from './dates';

/** Өмнөх сартай харьцуулсан өөрчлөлт, %. Өмнөх нь 0 бол null. Суурь нь |өмнөх| (алдагдлаас ашиг руу шилжихэд чиглэл зөв). */
/** Өмнөх утга ЭЕРЭГ үед л хувиар (сөрөг/0 суурьтай хувь төөрөгдүүлнэ) — бусад үед null, оронд нь deltaAmount */
export function deltaPercent(current: string, previous: string): number | null {
  const p = new Decimal(previous);
  if (p.lte(0)) return null;
  return new Decimal(current).minus(p).div(p.abs()).times(100).toDecimalPlaces(1).toNumber();
}

/** Дүнгийн зөрүү (current − previous) */
export function deltaAmount(current: string, previous: string): Decimal {
  return new Decimal(current).minus(previous);
}

export function formatDelta(pct: number | null): string {
  if (pct === null) return '—';
  return `${pct > 0 ? '+' : ''}${pct.toLocaleString('mn-MN', { maximumFractionDigits: 1 })}%`;
}

function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const f = raw / 10 ** exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return nice * 10 ** exp;
}

/** Нэг тэнхлэгийн "цэвэр" масштаб: 0-ийг үргэлж агуулна, сөрөг утгыг дэмжинэ. */
export function chartScale(values: number[], tickCount = 4): { min: number; max: number; step: number; ticks: number[] } {
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  if (hi === 0 && lo === 0) return { min: 0, max: 1, step: 1, ticks: [0, 1] };
  const step = niceStep((hi - lo) / tickCount);
  const max = Math.ceil(hi / step) * step;
  const min = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { min, max, step, ticks };
}

/** Тэнхлэгийн товч тэмдэг: 1.5 сая, 300 мянга */
export function compactMoney(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  const fmt = (v: number) => v.toLocaleString('mn-MN', { maximumFractionDigits: 1 });
  if (a >= 1e9) return `${sign}${fmt(a / 1e9)} тэрбум`;
  if (a >= 1e6) return `${sign}${fmt(a / 1e6)} сая`;
  if (a >= 1e3) return `${sign}${fmt(a / 1e3)} мянга`;
  return `${sign}${fmt(a)}`;
}

/** "2026-03" -> "3-р сар" */
export const periodLabel = (period: string): string => monthName(Number(period.slice(5, 7)));

export type DashboardTask = { key: keyof DashboardData['tasks']; label: string; count: number; to: string };

const TASK_DEFS: { key: keyof DashboardData['tasks']; label: string; to: string }[] = [
  { key: 'draftJournalEntries', label: 'Ноорог журналын бичилт', to: '/journal?status=draft' },
  { key: 'draftInvoices', label: 'Ноорог нэхэмжлэх', to: '/sales/invoices?status=draft' },
  { key: 'draftCashDocuments', label: 'Ноорог мөнгөн баримт', to: '/treasury/documents' },
  { key: 'newBankLines', label: 'Бүртгээгүй банкны хуулгын мөр', to: '/treasury/bank-statements' },
  { key: 'overdueInvoices', label: 'Хугацаа хэтэрсэн нэхэмжлэх', to: '/arap/receivables?overdue=true' },
  { key: 'openPastPeriods', label: 'Хаагаагүй өмнөх тайлант үе', to: '/periods' },
  { key: 'dueRecurringEntries', label: 'Хугацаа болсон давтагдах бичилт', to: '/journal/recurring' },
];

/** Тоо нь 0-ээс их ажлуудыг л буцаана. */
export function buildTasks(tasks: DashboardData['tasks']): DashboardTask[] {
  return TASK_DEFS.filter((d) => tasks[d.key] > 0).map((d) => ({ ...d, count: tasks[d.key] }));
}

/** Гүйлгээний хувь (хамгийн их = 100%), bar жагсаалтад */
export function barShare(value: string, max: string): number {
  const m = new Decimal(max);
  if (m.lte(0)) return 0;
  return Decimal.max(0, Decimal.min(100, new Decimal(value).div(m).times(100))).toDecimalPlaces(1).toNumber();
}
