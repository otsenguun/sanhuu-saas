import { Navigate, Outlet, useLocation } from 'react-router';
import { useCompanies, useCurrentCompany } from '@/api/hooks';
import { ErrorAlert, Spinner } from '@/components/ui';
import { useSession } from './session-context';

export function FullPageLoader() {
  return (
    <div className="flex h-screen items-center justify-center gap-2 text-sm text-slate-500">
      <Spinner />
      Ачаалж байна…
    </div>
  );
}

type FromState = { from?: string } | null;

/** Нэвтрээгүй бол /login руу */
export function RequireAuth() {
  const { status } = useSession();
  const location = useLocation();
  if (status === 'loading') return <FullPageLoader />;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <Outlet />;
}

/** Нэвтэрсэн хэрэглэгч login/register руу орохгүй — өмнөх хуудас руу нь буцаана */
export function PublicOnly() {
  const { status } = useSession();
  const location = useLocation();
  if (status === 'loading') return <FullPageLoader />;
  if (status === 'authenticated') {
    const from = (location.state as FromState)?.from;
    return <Navigate to={from && from !== '/login' && from !== '/register' ? from : '/'} replace />;
  }
  return <Outlet />;
}

/** Компани сонгоогүй (эсвэл гишүүн биш) бол /companies руу */
export function RequireCompany() {
  const { company, isLoading } = useCurrentCompany();
  const companies = useCompanies();
  if (isLoading) return <FullPageLoader />;
  if (companies.error) {
    return (
      <div className="mx-auto max-w-lg p-8">
        <ErrorAlert error={companies.error} onRetry={() => void companies.refetch()} />
      </div>
    );
  }
  if (!company) return <Navigate to="/companies" replace />;
  return <Outlet />;
}
