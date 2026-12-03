import type { ComponentType } from 'react';
import { Banknote, Boxes, Building, ChartColumn, HandCoins, LayoutDashboard, FileText, Settings2, Users, Wallet } from 'lucide-react';
import type { CompanyRole } from '@sanhuu/shared';
import { canViewAuditLog, canViewMembers } from '@/lib/permissions';

type Visible = (role: CompanyRole | undefined) => boolean;
export type Leaf = { to: string; label: string; visible?: Visible };
/** Tab: either a direct link (`to`) or a group of second-level links (`children`). */
export type Tab = { label: string; to?: string; children?: Leaf[]; visible?: Visible };
export type AppModule = {
  key: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  tabs: Tab[];
  /** URL for single-page modules without tabs. */
  to?: string;
};
export type ModuleGroup = { title?: string; modules: AppModule[] };

export const MODULE_GROUPS: ModuleGroup[] = [
  { modules: [{ key: 'dashboard', label: 'Хянах самбар', icon: LayoutDashboard, to: '/', tabs: [] }] },
  {
    title: 'Бүртгэл',
    modules: [
      {
        key: 'treasury',
        label: 'Мөнгөн хөрөнгө',
        icon: Wallet,
        tabs: [
          { label: 'Мөнгөн баримт', to: '/treasury/documents' },
          { label: 'Касс, харилцах', to: '/treasury/accounts' },
          { label: 'Кассын дэвтэр', to: '/treasury/cash-book' },
          { label: 'Гүйлгээний загвар', to: '/treasury/templates' },
        ],
      },
      {
        key: 'settlements',
        label: 'Авлага / Өглөг',
        icon: HandCoins,
        tabs: [
          { label: 'Нэгтгэл', to: '/arap' },
          {
            label: 'Авлага',
            children: [
              { to: '/arap/receivables', label: 'Жагсаалт' },
              { to: '/sales/invoices', label: 'Борлуулалтын нэхэмжлэх' },
              { to: '/ebarimt/receipts', label: 'e-barimt баримт' },
              { to: '/reports/receivables-aging', label: 'Насжилт' },
            ],
          },
          {
            label: 'Өглөг',
            children: [
              { to: '/arap/payables', label: 'Жагсаалт' },
              { to: '/purchases/invoices', label: 'Худалдан авалтын нэхэмжлэх' },
              { to: '/reports/payables-aging', label: 'Насжилт' },
            ],
          },
          { label: 'Товчоо', to: '/reports/partner-balances' },
          { label: 'Тооцоо нийлсэн акт', to: '/reports/statement' },
        ],
      },
      { key: 'partners', label: 'Харилцагч', icon: Users, to: '/partners', tabs: [] },
      {
        key: 'inventory',
        label: 'Бараа материал',
        icon: Boxes,
        tabs: [
          { label: 'Баримт', to: '/inventory/documents' },
          { label: 'Бараа', to: '/inventory/items' },
          { label: 'Агуулах', to: '/inventory/warehouses' },
          { label: 'Үлдэгдэл', to: '/inventory/reports/balance' },
          { label: 'Товчоо', to: '/inventory/reports/summary' },
          { label: 'Барааны карт', to: '/inventory/reports/item-card' },
        ],
      },
      {
        key: 'fixed-assets',
        label: 'Үндсэн хөрөнгө',
        icon: Building,
        tabs: [
          { label: 'Хөрөнгө', to: '/fixed-assets/assets' },
          { label: 'Элэгдэл', to: '/fixed-assets/depreciation' },
          { label: 'Хөрөнгийн бүртгэл', to: '/fixed-assets/reports/register' },
          { label: 'Элэгдлийн тайлан', to: '/fixed-assets/reports/depreciation' },
        ],
      },
      {
        key: 'payroll',
        label: 'Цалин',
        icon: Banknote,
        tabs: [
          { label: 'Цалингийн тооцоо', to: '/payroll/runs' },
          { label: 'Ажилтан', to: '/payroll/employees' },
          { label: 'Жилийн тайлан', to: '/payroll/reports/annual' },
        ],
      },
      {
        key: 'journal',
        label: 'Ерөнхий журнал',
        icon: FileText,
        tabs: [
          { label: 'Журналын бичилт', to: '/journal' },
          { label: 'Дансны төлөвлөгөө', to: '/accounts' },
          { label: 'Тайлант үе', to: '/periods' },
        ],
      },
    ],
  },
  {
    title: 'Тайлан',
    modules: [
      {
        key: 'reports',
        label: 'Тайлан',
        icon: ChartColumn,
        tabs: [
          { label: 'Гүйлгээ баланс', to: '/reports/trial-balance' },
          { label: 'Ерөнхий дэвтэр', to: '/reports/general-ledger' },
          { label: 'НӨАТ-ын бүртгэл', to: '/reports/vat-register' },
          { label: 'Санхүүгийн байдал', to: '/reports/financial-position' },
          { label: 'Орлогын дэлгэрэнгүй', to: '/reports/income-statement' },
          { label: 'Тайлангийн мөр', to: '/reports/statement-mapping' },
        ],
      },
    ],
  },
  {
    title: 'Тохиргоо',
    modules: [
      {
        key: 'settings',
        label: 'Тохиргоо',
        icon: Settings2,
        tabs: [
          { label: 'Эхний үлдэгдэл', to: '/settings/opening-balances' },
          { label: 'Борлуулалт', to: '/settings/invoicing' },
          { label: 'e-barimt', to: '/settings/ebarimt' },
          { label: 'Бараа материал', to: '/settings/inventory' },
          { label: 'Үндсэн хөрөнгө', to: '/settings/fixed-assets' },
          { label: 'Цалин', to: '/settings/payroll' },
          { label: 'Захиалга', to: '/settings/billing' },
          { label: 'Гишүүд', to: '/settings/members', visible: canViewMembers },
          { label: 'Үйлдлийн түүх', to: '/audit-log', visible: canViewAuditLog },
        ],
      },
    ],
  },
];

const isVisible = (v: Visible | undefined, role: CompanyRole | undefined) => !v || v(role);

/** Tab with visible children resolved; `to` is the first visible target. */
export type ResolvedTab = { label: string; to: string; children: Leaf[] };

export function visibleTabs(mod: AppModule, role: CompanyRole | undefined): ResolvedTab[] {
  const out: ResolvedTab[] = [];
  for (const t of mod.tabs) {
    if (!isVisible(t.visible, role)) continue;
    const children = (t.children ?? []).filter((c) => isVisible(c.visible, role));
    const to = t.to ?? children[0]?.to;
    if (to) out.push({ label: t.label, to, children });
  }
  return out;
}

export function moduleHref(mod: AppModule, role: CompanyRole | undefined): string | undefined {
  return mod.to ?? visibleTabs(mod, role)[0]?.to;
}

export function visibleGroups(role: CompanyRole | undefined): ModuleGroup[] {
  return MODULE_GROUPS.map((g) => ({ ...g, modules: g.modules.filter((m) => moduleHref(m, role) !== undefined) })).filter(
    (g) => g.modules.length > 0,
  );
}

export type ActiveNav = { module: AppModule; tab?: Tab; leaf?: Leaf };
type Entry = { path: string; nav: ActiveNav };

function buildEntries(groups: ModuleGroup[]): Entry[] {
  const entries: Entry[] = [];
  for (const g of groups) {
    for (const module of g.modules) {
      if (module.to) entries.push({ path: module.to, nav: { module } });
      for (const tab of module.tabs) {
        if (tab.to) entries.push({ path: tab.to, nav: { module, tab } });
        for (const leaf of tab.children ?? []) entries.push({ path: leaf.to, nav: { module, tab, leaf } });
      }
    }
  }
  return entries;
}

const ENTRIES = buildEntries(MODULE_GROUPS);

function normalize(pathname: string): string {
  const p = pathname.split(/[?#]/)[0] ?? '';
  if (!p) return '/';
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}

/** Longest URL-prefix (on segment boundary) match; `/` matches only exactly. */
export function matchNav(pathname: string): ActiveNav | null {
  const p = normalize(pathname);
  let best: Entry | null = null;
  for (const e of ENTRIES) {
    const hit = e.path === '/' ? p === '/' : p === e.path || p.startsWith(e.path + '/');
    if (hit && (!best || e.path.length > best.path.length)) best = e;
  }
  return best?.nav ?? null;
}
