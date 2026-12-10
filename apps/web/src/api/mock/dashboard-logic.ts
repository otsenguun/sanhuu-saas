import Decimal from 'decimal.js';
import type { ArapSummary, DashboardData, OpenItem } from '@sanhuu/shared';

type Line = { accountId: string; debit: string; credit: string };
export type DashEntry = { status: string; number: string | null; source: string; date: string; lines: Line[] };

export type DashInput = {
  date: string;
  fiscalYearStartMonth: number;
  accounts: { id: string; type: string }[];
  cashAccounts: { id: string; name: string; kind: 'cash' | 'bank'; accountId: string; isActive: boolean }[];
  entries: DashEntry[];
  invoices: { kind: string; status: string; date: string; partnerId: string; net: string }[];
  partners: { id: string; name: string }[];
  draftCashDocs: number;
  newBankLines: number;
  periods: { status: string; endDate: string }[];
  openItems: OpenItem[];
  arap: ArapSummary;
  inventoryValue: string | null;
  dueRecurringEntries: number;
};

const D = (v: Decimal.Value) => new Decimal(v);
const money = (d: Decimal) => d.toFixed(2);
const ym = (iso: string) => iso.slice(0, 7);

function prevMonths(period: string, n: number): string[] {
  let y = Number(period.slice(0, 4));
  let m = Number(period.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return out;
}

export function buildDashboard(i: DashInput): DashboardData {
  const type = new Map(i.accounts.map((a) => [a.id, a.type]));
  const cashIds = new Set(i.cashAccounts.map((c) => c.accountId));
  const posted = i.entries.filter((e) => e.status !== 'draft' && e.number && e.date <= i.date);
  const pl = posted.filter((e) => e.source !== 'closing' && e.source !== 'opening');

  const pnlRange = (from: string, to: string) => {
    let rev = D(0);
    let exp = D(0);
    for (const e of pl) {
      if (e.date < from || e.date > to) continue;
      for (const l of e.lines) {
        const t = type.get(l.accountId);
        if (t === 'revenue') rev = rev.plus(l.credit).minus(l.debit);
        else if (t === 'expense') exp = exp.plus(l.debit).minus(l.credit);
      }
    }
    return { revenue: money(rev), expense: money(exp), profit: money(rev.minus(exp)) };
  };

  const cur = ym(i.date);
  const months = prevMonths(cur, 13);
  const prev = months[11]!;
  const trend = months.slice(1).map((p) => {
    const r = pnlRange(`${p}-01`, `${p}-31`);
    let cin = D(0);
    let cout = D(0);
    for (const e of posted) {
      if (ym(e.date) !== p || e.lines.every((l) => cashIds.has(l.accountId))) continue;
      for (const l of e.lines) if (cashIds.has(l.accountId)) { cin = cin.plus(l.debit); cout = cout.plus(l.credit); }
    }
    return { period: p, ...r, cashIn: money(cin), cashOut: money(cout) };
  });

  const accounts = i.cashAccounts.filter((c) => c.isActive).map((c) => {
    let bal = D(0);
    for (const e of posted) for (const l of e.lines) if (l.accountId === c.accountId) bal = bal.plus(l.debit).minus(l.credit);
    return { id: c.id, name: c.name, kind: c.kind, balance: money(bal) };
  });

  const year = Number(i.date.slice(0, 4));
  const startMonth = i.fiscalYearStartMonth;
  const curMonth = Number(i.date.slice(5, 7));
  const fyYear = curMonth >= startMonth ? year : year - 1;
  const ytdFrom = `${fyYear}-${String(startMonth).padStart(2, '0')}-01`;

  const byPartner = new Map<string, Decimal>();
  for (const v of i.invoices) {
    if (v.kind !== 'sales' || v.status !== 'posted' || v.date < ytdFrom || v.date > i.date) continue;
    byPartner.set(v.partnerId, (byPartner.get(v.partnerId) ?? D(0)).plus(v.net));
  }
  const topCustomers = [...byPartner.entries()]
    .sort((a, b) => b[1].comparedTo(a[1]))
    .slice(0, 5)
    .map(([partnerId, r]) => ({ partnerId, name: i.partners.find((p) => p.id === partnerId)?.name ?? '—', revenue: money(r) }));

  return {
    date: i.date,
    cash: { total: money(accounts.reduce((s, a) => s.plus(a.balance), D(0))), accounts },
    receivable: { outstanding: i.arap.receivable.outstanding, overdue: i.arap.receivable.overdue },
    payable: { outstanding: i.arap.payable.outstanding, overdue: i.arap.payable.overdue },
    pnl: { month: pnlRange(`${cur}-01`, i.date), prevMonth: pnlRange(`${prev}-01`, `${prev}-31`), ytd: pnlRange(ytdFrom, i.date) },
    trend,
    topCustomers,
    inventoryValue: i.inventoryValue,
    tasks: {
      draftJournalEntries: i.entries.filter((e) => e.status === 'draft').length,
      draftInvoices: i.invoices.filter((v) => v.status === 'draft').length,
      draftCashDocuments: i.draftCashDocs,
      newBankLines: i.newBankLines,
      overdueInvoices: i.openItems.filter((o) => o.side === 'receivable' && o.status === 'open' && o.overdue).length,
      openPastPeriods: i.periods.filter((p) => p.status === 'open' && p.endDate < `${cur}-01`).length,
      dueRecurringEntries: i.dueRecurringEntries,
    },
  };
}
