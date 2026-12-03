import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, NavLink, Outlet, useNavigate, useNavigation } from 'react-router';
import {
  BookOpen,
  Boxes,
  TrendingDown,
  ClipboardList,
  Package,
  Warehouse,
  BookText,
  Building,
  CalendarDays,
  ChartColumn,
  Check,
  Clock,
  Percent,
  ReceiptText,
  ShoppingCart,
  Settings2,
  ChevronsUpDown,
  CreditCard,
  FileStack,
  Landmark,
  Link2,
  History,
  ShieldCheck,
  UserCog,
  Banknote,
  Coins,
  FileText,
  HandCoins,
  LayoutDashboard,
  ListTree,
  LogOut,
  Plus,
  Receipt,
  Scale,
  Users,
  Wallet,
} from 'lucide-react';
import { CompanyRoleLabel, type CompanyRole } from '@sanhuu/shared';
import { useCompanies, useCurrentCompany } from '@/api/hooks';
import { isMockApi } from '@/api';
import { useSession } from '@/auth/session-context';
import { cn } from '@/lib/cn';
import { canViewAuditLog, canViewMembers } from '@/lib/permissions';
import { Badge } from '@/components/ui';
import { SubscriptionBadge, SubscriptionNotice } from '@/components/subscription';
import { Logo } from './Logo';

type NavItem = { to: string; label: string; icon: ComponentType<{ className?: string }>; end?: boolean; visible?: (role: CompanyRole | undefined) => boolean };
type NavSection = { title?: string; items: NavItem[] };

const NAV: NavSection[] = [
  {
    items: [
      { to: '/', label: 'Хянах самбар', icon: LayoutDashboard, end: true },
      { to: '/partners', label: 'Харилцагч', icon: Users },
    ],
  },
  {
    title: 'Ерөнхий журнал',
    items: [
      { to: '/journal', label: 'Журналын бичилт', icon: FileText },
      { to: '/accounts', label: 'Дансны төлөвлөгөө', icon: ListTree },
      { to: '/periods', label: 'Тайлант үе', icon: CalendarDays },
    ],
  },
  {
    title: 'Борлуулалт',
    items: [
      { to: '/sales/invoices', label: 'Борлуулалтын нэхэмжлэх', icon: ReceiptText },
      { to: '/ebarimt/receipts', label: 'e-barimt баримтууд', icon: Receipt },
    ],
  },
  {
    title: 'Худалдан авалт',
    items: [{ to: '/purchases/invoices', label: 'Худалдан авалтын нэхэмжлэх', icon: ShoppingCart }],
  },
  {
    title: 'Бараа материал',
    items: [
      { to: '/inventory/items', label: 'Бараа', icon: Package },
      { to: '/inventory/warehouses', label: 'Агуулах', icon: Warehouse },
      { to: '/inventory/documents', label: 'Бараа материалын баримт', icon: Boxes },
      { to: '/inventory/reports/balance', label: 'Барааны үлдэгдэл', icon: ClipboardList },
      { to: '/inventory/reports/summary', label: 'Барааны товчоо', icon: ClipboardList },
      { to: '/inventory/reports/item-card', label: 'Барааны карт', icon: ClipboardList },
    ],
  },
  {
    title: 'Үндсэн хөрөнгө',
    items: [
      { to: '/fixed-assets/assets', label: 'Хөрөнгө', icon: Building },
      { to: '/fixed-assets/depreciation', label: 'Элэгдэл', icon: TrendingDown },
      { to: '/fixed-assets/reports/register', label: 'Хөрөнгийн бүртгэл', icon: ClipboardList },
      { to: '/fixed-assets/reports/depreciation', label: 'Элэгдлийн тайлан', icon: ClipboardList },
    ],
  },
  {
    title: 'Цалин',
    items: [
      { to: '/payroll/employees', label: 'Ажилтан', icon: Users },
      { to: '/payroll/runs', label: 'Цалингийн тооцоо', icon: Banknote },
      { to: '/payroll/reports/annual', label: 'Жилийн тайлан', icon: ClipboardList },
    ],
  },
  {
    title: 'Мөнгөн хөрөнгө',
    items: [
      { to: '/treasury/accounts', label: 'Касс, харилцах', icon: Wallet },
      { to: '/treasury/documents', label: 'Мөнгөн баримт', icon: Receipt },
      { to: '/treasury/templates', label: 'Гүйлгээний загвар', icon: FileStack },
      { to: '/treasury/cash-book', label: 'Кассын дэвтэр', icon: BookOpen },
    ],
  },
  {
    title: 'Тайлан',
    items: [
      { to: '/reports/trial-balance', label: 'Гүйлгээ баланс', icon: Scale },
      { to: '/reports/general-ledger', label: 'Ерөнхий дэвтэр', icon: BookText },
      { to: '/reports/partner-balances', label: 'Авлага, өглөгийн товчоо', icon: HandCoins },
      { to: '/reports/receivables-aging', label: 'Авлагын насжилт', icon: Clock },
      { to: '/reports/payables-aging', label: 'Өглөгийн насжилт', icon: Clock },
      { to: '/reports/statement', label: 'Тооцоо нийлсэн акт', icon: Scale },
      { to: '/reports/vat-register', label: 'НӨАТ-ын бүртгэл', icon: Percent },
      { to: '/reports/financial-position', label: 'Санхүүгийн байдлын тайлан', icon: Landmark },
      { to: '/reports/income-statement', label: 'Орлогын дэлгэрэнгүй тайлан', icon: ChartColumn },
      { to: '/reports/statement-mapping', label: 'Дансны тайлангийн мөр', icon: Link2 },
    ],
  },
  {
    title: 'Тохиргоо',
    items: [
      { to: '/settings/invoicing', label: 'Борлуулалтын тохиргоо', icon: Settings2 },
      { to: '/settings/inventory', label: 'Бараа материалын тохиргоо', icon: Settings2 },
      { to: '/settings/fixed-assets', label: 'Үндсэн хөрөнгийн тохиргоо', icon: Settings2 },
      { to: '/settings/payroll', label: 'Цалингийн тохиргоо', icon: Settings2 },
      { to: '/settings/ebarimt', label: 'e-barimt тохиргоо', icon: Settings2 },
      { to: '/settings/opening-balances', label: 'Эхний үлдэгдэл', icon: Coins },
      { to: '/settings/billing', label: 'Захиалга', icon: CreditCard },
      { to: '/settings/members', label: 'Гишүүд', icon: UserCog, visible: canViewMembers },
      { to: '/audit-log', label: 'Үйлдлийн түүх', icon: History, visible: canViewAuditLog },
    ],
  },
];

function Sidebar() {
  const { company } = useCurrentCompany();
  const sections = NAV.map((s) => ({ ...s, items: s.items.filter((i) => !i.visible || i.visible(company?.role)) })).filter((s) => s.items.length > 0);
  return (
    <aside className="flex w-56 shrink-0 flex-col bg-slate-900 text-slate-300 print:hidden">
      <div className="flex h-14 items-center border-b border-slate-800 px-4">
        <Logo dark />
      </div>
      <nav className="flex-1 overflow-y-auto px-2 py-3">
        {sections.map((section, i) => (
          <div key={i} className="mb-4">
            {section.title && (
              <div className="mb-1 px-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{section.title}</div>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors',
                        isActive ? 'bg-slate-800 font-medium text-white' : 'hover:bg-slate-800/60 hover:text-white',
                      )
                    }
                  >
                    <item.icon className="size-4 shrink-0" />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {isMockApi && (
        <div className="border-t border-slate-800 px-4 py-2 text-[11px] text-amber-300/90">Туршилтын горим (mock API)</div>
      )}
    </aside>
  );
}

function CompanySwitcher() {
  const { company } = useCurrentCompany();
  const { data: companies = [] } = useCompanies();
  const { selectCompany } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex max-w-xs items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-sm hover:bg-slate-50"
      >
        <Building className="size-4 shrink-0 text-slate-500" />
        <span className="min-w-0">
          <span className="block truncate font-medium text-slate-900">{company?.name}</span>
        </span>
        {company && <span className="hidden text-xs text-slate-500 md:inline">· {CompanyRoleLabel[company.role]}</span>}
        <ChevronsUpDown className="size-3.5 shrink-0 text-slate-400" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 z-40 mt-1 w-80 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Компаниуд</div>
          {companies.map((c) => (
            <button
              key={c.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                if (c.id !== company?.id) {
                  selectCompany(c.id);
                  navigate('/');
                }
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
            >
              <span className="flex size-4 items-center justify-center">
                {c.id === company?.id && <Check className="size-4 text-blue-700" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-900">{c.name}</span>
                <span className="block text-xs text-slate-500">
                  РД {c.registrationNumber} · {CompanyRoleLabel[c.role]}
                </span>
              </span>
            </button>
          ))}
          <div className="my-1 border-t border-slate-100" />
          <Link
            to="/companies"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-sm text-blue-700 hover:bg-slate-50"
          >
            <Plus className="size-4" />
            Компани сонгох / шинээр үүсгэх
          </Link>
        </div>
      )}
    </div>
  );
}

export function UserMenu() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right leading-tight sm:block">
        <div className="text-sm font-medium text-slate-800">{user?.fullName}</div>
        <div className="text-xs text-slate-500">{user?.email}</div>
      </div>
      <Link
        to="/account/security"
        className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        title="Аюулгүй байдал (2FA)"
      >
        <ShieldCheck className="size-4" />
        <span className="hidden lg:inline">Аюулгүй байдал</span>
      </Link>
      <button
        type="button"
        onClick={async () => {
          await logout();
          navigate('/login', { replace: true });
        }}
        className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        title="Гарах"
      >
        <LogOut className="size-4" />
        <span className="hidden md:inline">Гарах</span>
      </button>
    </div>
  );
}

export function AppLayout() {
  const { company } = useCurrentCompany();
  // Lazy хуудасны chunk ачаалж байх үед дээд талд нимгэн зурвас
  const navigating = useNavigation().state === 'loading';
  return (
    <div className="flex h-screen bg-slate-50 print:block print:h-auto print:bg-white">
      <Sidebar />
      <div className="relative flex min-w-0 flex-1 flex-col print:block">
        {navigating && <div className="absolute inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-blue-600 print:hidden" aria-hidden />}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 print:hidden">
          <div className="flex items-center gap-3">
            <CompanySwitcher />
            {company?.isVatPayer && <Badge tone="blue">НӨАТ төлөгч</Badge>}
            <SubscriptionBadge />
          </div>
          <UserMenu />
        </header>
        <SubscriptionNotice key={company?.id ?? 'none'} />
        <main className="flex-1 overflow-auto px-6 py-5 print:overflow-visible print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
