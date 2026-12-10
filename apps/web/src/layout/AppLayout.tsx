import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useNavigation } from 'react-router';
import { Building, Check, LayoutList, Lock, ChevronsUpDown, LogOut, Plus, ShieldAlert, ShieldCheck } from 'lucide-react';
import { CompanyRoleLabel } from '@sanhuu/shared';
import { useCompanies, useCurrentCompany, useMe } from '@/api/hooks';
import { isMockApi } from '@/api';
import { useSession } from '@/auth/session-context';
import { cn } from '@/lib/cn';
import { NAV_MODULE_CODE } from '@/lib/module-access';
import { useModuleAccess } from '@/lib/module-access';
import { ModuleLockBanner, ModuleLockProvider } from '@/components/module-lock';
import { Badge } from '@/components/ui';
import { SubscriptionBadge, SubscriptionNotice } from '@/components/subscription';
import { Logo } from './Logo';
import { QuickSearch } from './CommandPalette';
import { matchNav, moduleHref, visibleGroups, visibleTabs } from './modules';

function LockIcon({ code }: { code: NonNullable<(typeof NAV_MODULE_CODE)[string]> }) {
  const { allowed } = useModuleAccess(code);
  if (allowed) return null;
  return <Lock className="ml-auto size-3 shrink-0 text-slate-500" aria-label="Багцад ороогүй" />;
}

function Sidebar() {
  const { company } = useCurrentCompany();
  const { pathname } = useLocation();
  const role = company?.role;
  const activeKey = matchNav(pathname)?.module.key;
  const groups = visibleGroups(role);
  return (
    <aside className="flex w-56 shrink-0 flex-col bg-slate-900 text-slate-300 print:hidden">
      <div className="flex h-14 items-center border-b border-slate-800 px-4">
        <Logo dark />
      </div>
      <nav aria-label="Үндсэн цэс" className="flex-1 overflow-y-auto px-2 py-3">
        {groups.map((group, i) => (
          <div key={i} className="mb-4">
            {group.title && (
              <div className="mb-1 px-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{group.title}</div>
            )}
            <ul className="space-y-0.5">
              {group.modules.map((mod) => {
                const active = mod.key === activeKey;
                return (
                  <li key={mod.key}>
                    <Link
                      to={moduleHref(mod, role) ?? '/'}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors',
                        active ? 'bg-slate-800 font-medium text-white' : 'hover:bg-slate-800/60 hover:text-white',
                      )}
                    >
                      <mod.icon className="size-4 shrink-0" />
                      {mod.label}
                      {NAV_MODULE_CODE[mod.key] && <LockIcon code={NAV_MODULE_CODE[mod.key]!} />}
                    </Link>
                  </li>
                );
              })}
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

function ModuleTabs() {
  const { company } = useCurrentCompany();
  const { pathname } = useLocation();
  const active = matchNav(pathname);
  if (!active) return null;
  const tabs = visibleTabs(active.module, company?.role);
  if (tabs.length === 0) return null;
  const activeTab = tabs.find((t) => t.label === active.tab?.label);
  const subTabs = activeTab && activeTab.children.length > 0 ? activeTab.children : null;

  const tabClass = (isActive: boolean) =>
    cn(
      'shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors',
      isActive ? 'border-blue-600 font-medium text-blue-700' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900',
    );

  return (
    <div className="shrink-0 border-b border-slate-200 bg-white px-5 print:hidden">
      <nav aria-label={active.module.label} className="-mb-px flex overflow-x-auto">
        {tabs.map((t) => {
          const isActive = t.label === activeTab?.label;
          return (
            <Link key={t.label} to={t.to} aria-current={isActive ? 'page' : undefined} className={tabClass(isActive)}>
              {t.label}
            </Link>
          );
        })}
      </nav>
      {subTabs && (
        <nav aria-label={`${activeTab?.label} дэд цэс`} className="flex gap-1 overflow-x-auto border-t border-slate-100 py-1.5">
          {subTabs.map((c) => {
            const isActive = c.to === active.leaf?.to;
            return (
              <Link
                key={c.to}
                to={c.to}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-sm transition-colors',
                  isActive ? 'bg-blue-50 font-medium text-blue-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                {c.label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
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
            <LayoutList className="size-4" />
            Бүх компанийн самбар
          </Link>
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
  const isAdmin = useMe().data?.isPlatformAdmin === true;
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right leading-tight sm:block">
        <div className="text-sm font-medium text-slate-800">{user?.fullName}</div>
        <div className="text-xs text-slate-500">{user?.email}</div>
      </div>
      {isAdmin && (
        <Link
          to="/admin"
          className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          title="Платформын админ"
        >
          <ShieldAlert className="size-4" />
          <span className="hidden lg:inline">Платформын админ</span>
        </Link>
      )}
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
          <div className="flex shrink-0 items-center gap-3">
            <CompanySwitcher />
            {company?.isVatPayer && <Badge tone="blue">НӨАТ төлөгч</Badge>}
            <SubscriptionBadge />
          </div>
          <div className="flex min-w-0 flex-1 justify-center">
            <QuickSearch />
          </div>
          <UserMenu />
        </header>
        <SubscriptionNotice key={company?.id ?? 'none'} />
        <ModuleTabs />
        <ModuleLockBanner />
        <main className="flex-1 overflow-auto px-6 py-5 print:overflow-visible print:p-0">
          <ModuleLockProvider>
            <Outlet />
          </ModuleLockProvider>
        </main>
      </div>
    </div>
  );
}
