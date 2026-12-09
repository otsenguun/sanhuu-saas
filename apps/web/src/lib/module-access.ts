import { BillingModuleLabel, type BillingModuleCode } from '@sanhuu/shared';
import { useSubscription } from '@/api/hooks';
import { matchNav } from '@/layout/modules';

/** Цэсийн модуль (key) → багцын модулийн код. Бусад модуль бүх багцад орсон. */
export const NAV_MODULE_CODE: Record<string, BillingModuleCode> = {
  inventory: 'inventory',
  'fixed-assets': 'fixed_assets',
  payroll: 'payroll',
};

/** Тохиргоо доторх модулийн таб (URL) → багцын модулийн код */
export const SETTINGS_TAB_MODULE_CODE: Record<string, BillingModuleCode> = {
  '/settings/inventory': 'inventory',
  '/settings/fixed-assets': 'fixed_assets',
  '/settings/payroll': 'payroll',
};

/** URL-д хамаарах модулийн код (байхгүй бол null) */
export function moduleCodeForPath(pathname: string): BillingModuleCode | null {
  const nav = matchNav(pathname);
  if (!nav) return null;
  if (nav.module.key === 'settings') return (nav.tab?.to && SETTINGS_TAB_MODULE_CODE[nav.tab.to]) || null;
  return NAV_MODULE_CODE[nav.module.key] ?? null;
}

/** `modules`: null/undefined (хязгааргүй эсвэл үл мэдэгдэх) → нээлттэй */
export const isModuleAllowed = (modules: readonly BillingModuleCode[] | null | undefined, code: BillingModuleCode): boolean =>
  !modules || modules.includes(code);

export function useModuleAccess(code: BillingModuleCode | null): { allowed: boolean; loading: boolean } {
  const { data, isLoading } = useSubscription();
  if (!code) return { allowed: true, loading: false };
  return { allowed: isModuleAllowed(data?.modules, code), loading: isLoading };
}

export const moduleLabel = (code: BillingModuleCode): string => BillingModuleLabel[code];
