import type { BillingModuleCode } from '@sanhuu/shared';

export interface PlanSeed {
  code: string;
  name: string;
  description: string;
  monthlyPrice: string;
  yearlyPrice: string;
  maxUsers: number | null;
  maxCompanies: number | null;
  modules: BillingModuleCode[];
  sortOrder: number;
}

const STARTER_MODULES: BillingModuleCode[] = ['ledger', 'treasury', 'partners', 'ebarimt', 'reports'];
const ALL_MODULES: BillingModuleCode[] = [...STARTER_MODULES, 'inventory', 'fixed_assets', 'payroll'];

/**
 * PLAN.md §5.1-ийн ЖИШЭЭ үнэ (зах зээлийн судалгаагаар тохируулна). Жилийн үнэ ≈ 2 сар үнэгүй.
 * Seed нь байхгүй багцыг л нэмнэ — DB дээр засварласан үнэ/хязгаарыг дарж бичихгүй.
 */
export const PLAN_SEEDS: PlanSeed[] = [
  {
    code: 'starter',
    name: 'Эхлэл',
    description: '1 компани, 2 хэрэглэгч: мөнгөн хөрөнгө, тооцоо, и-баримт, тайлан',
    monthlyPrice: '49000.00',
    yearlyPrice: '490000.00',
    maxUsers: 2,
    maxCompanies: 1,
    modules: STARTER_MODULES,
    sortOrder: 10,
  },
  {
    code: 'business',
    name: 'Бизнес',
    description: 'Эхлэл багц дээр нэмээд бараа материал, үндсэн хөрөнгө, цалин; 5 хэрэглэгч',
    monthlyPrice: '99000.00',
    yearlyPrice: '990000.00',
    maxUsers: 5,
    maxCompanies: 1,
    modules: ALL_MODULES,
    sortOrder: 20,
  },
  {
    code: 'office',
    name: 'Нягтлан оффис',
    description: 'Олон компани (10 хүртэл), бүх модуль — нягтлан бодох бүртгэлийн оффист',
    monthlyPrice: '199000.00',
    yearlyPrice: '1990000.00',
    maxUsers: null,
    maxCompanies: 10,
    modules: ALL_MODULES,
    sortOrder: 30,
  },
];
