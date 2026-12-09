import { Link, NavLink, Outlet } from 'react-router';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { useMe } from '@/api/hooks';
import { Card, ErrorAlert, LinkButton, PageLoader } from '@/components/ui';
import { adminAccess } from '@/lib/admin';
import { cn } from '@/lib/cn';
import { NotFoundPage } from '@/pages/ErrorPages';

const TABS = [
  { to: '/admin', label: 'Тойм', end: true },
  { to: '/admin/companies', label: 'Компаниуд', end: false },
  { to: '/admin/users', label: 'Хэрэглэгчид', end: false },
];

/** Платформын админ: компанийн layout-аас гадуур. Зөвхөн админ + 2FA-тай хэрэглэгчид. */
export function AdminLayout() {
  const me = useMe();
  if (me.isLoading) return <PageLoader />;
  if (me.error)
    return (
      <div className="mx-auto max-w-lg p-8">
        <ErrorAlert error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  const access = adminAccess(me.data);
  if (access === 'denied') return <NotFoundPage />;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-5">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <ShieldAlert className="size-5 text-blue-700" aria-hidden />
            Платформын админ
          </div>
          <Link to="/" className="flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900">
            <ArrowLeft className="size-4" aria-hidden />
            Аппликейшн рүү буцах
          </Link>
        </div>
        {access === 'ok' && (
          <nav className="mx-auto flex max-w-7xl gap-1" aria-label="Админ цэс">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  cn(
                    'border-b-2 px-3 py-2 text-sm font-medium',
                    isActive ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-600 hover:text-slate-900',
                  )
                }
              >
                {t.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-7xl p-5">
        {access === 'needs-mfa' ? (
          <Card className="mx-auto mt-10 max-w-lg p-6 text-center">
            <h1 className="text-lg font-semibold text-slate-900">Админ үйлдэлд 2FA заавал</h1>
            <p className="mt-2 text-sm text-slate-600">
              Платформын админ самбарт хандахын тулд өөрийн бүртгэлд хоёр шатлалт баталгаажуулалт (2FA) идэвхжүүлсэн байх шаардлагатай.
            </p>
            <LinkButton to="/account/security" variant="primary" className="mt-4">
              2FA идэвхжүүлэх
            </LinkButton>
          </Card>
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  );
}
