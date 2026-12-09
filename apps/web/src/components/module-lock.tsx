import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { CreditCard, Lock } from 'lucide-react';
import { ModuleLockContext } from '@/lib/module-lock-context';
import { moduleCodeForPath, moduleLabel, useModuleAccess } from '@/lib/module-access';
import { BILLING_PATH } from './subscription';
import { LinkButton } from './ui';

/** Модулийн агуулгыг (Outlet) ороож, багцад ороогүй модулийн хуудсанд түгжээ өгнө */
export function ModuleLockProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const code = moduleCodeForPath(pathname);
  const { allowed } = useModuleAccess(code);
  const locked = !!code && !allowed;
  return <ModuleLockContext.Provider value={{ locked, label: code ? moduleLabel(code) : null }}>{children}</ModuleLockContext.Provider>;
}

/** ModuleTabs-ийн доор: «…» модуль таны багцад ороогүй */
export function ModuleLockBanner() {
  const { pathname } = useLocation();
  const code = moduleCodeForPath(pathname);
  const { allowed } = useModuleAccess(code);
  if (!code || allowed || pathname.startsWith(BILLING_PATH)) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-5 py-2 text-sm text-amber-900 print:hidden">
      <Lock className="size-4 shrink-0" aria-hidden />
      <span>«{moduleLabel(code)}» модуль таны багцад ороогүй — зөвхөн харах горим</span>
      <LinkButton to={BILLING_PATH} size="sm" variant="primary" icon={<CreditCard className="size-3.5" />} className="ml-auto">
        Багц ахиулах
      </LinkButton>
    </div>
  );
}
