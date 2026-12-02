import Decimal from 'decimal.js';
import { AssetInput, type Asset, type AssetCategory, type DepreciationMethod, type DisposalType } from '@sanhuu/shared';
import { parseMoneyInput } from './money-input';

/** Хөрөнгийн маягтын төлөв (бүх талбар string) */
export type AssetDraft = {
  code: string;
  name: string;
  categoryId: string;
  acquisitionDate: string;
  inServiceDate: string;
  cost: string;
  salvageValue: string;
  method: DepreciationMethod;
  decliningFactor: string;
  usefulLifeMonths: string;
  taxUsefulLifeMonths: string;
  openingAccumulatedDepreciation: string;
  openingTaxAccumulatedDepreciation: string;
  /** YYYY-MM */
  openingPeriod: string;
  location: string;
  responsiblePerson: string;
  description: string;
};

export const emptyAssetDraft = (date: string): AssetDraft => ({
  code: '',
  name: '',
  categoryId: '',
  acquisitionDate: date,
  inServiceDate: date,
  cost: '',
  salvageValue: '',
  method: 'straight_line',
  decliningFactor: '2',
  usefulLifeMonths: '',
  taxUsefulLifeMonths: '',
  openingAccumulatedDepreciation: '',
  openingTaxAccumulatedDepreciation: '',
  openingPeriod: '',
  location: '',
  responsiblePerson: '',
  description: '',
});

const moneyField = (v: string): string => (v === '0.00' ? '' : v);

export const draftFromAsset = (a: Asset): AssetDraft => ({
  code: a.code,
  name: a.name,
  categoryId: a.category.id,
  acquisitionDate: a.acquisitionDate,
  inServiceDate: a.inServiceDate,
  cost: a.cost,
  salvageValue: moneyField(a.salvageValue),
  method: a.method,
  decliningFactor: a.decliningFactor,
  usefulLifeMonths: String(a.usefulLifeMonths),
  taxUsefulLifeMonths: String(a.taxUsefulLifeMonths),
  openingAccumulatedDepreciation: moneyField(a.openingAccumulatedDepreciation),
  openingTaxAccumulatedDepreciation: moneyField(a.openingTaxAccumulatedDepreciation),
  openingPeriod: a.openingPeriod ?? '',
  location: a.location ?? '',
  responsiblePerson: a.responsiblePerson ?? '',
  description: a.description ?? '',
});

/** Ангилал сонгоход арга, ашиглах хугацаа, татварын хугацааг ангиллын анхдагчаар бөглөнө */
export const applyCategoryDefaults = (d: AssetDraft, cat: Pick<AssetCategory, 'id' | 'defaultMethod' | 'defaultUsefulLifeMonths' | 'taxUsefulLifeMonths'>): AssetDraft => ({
  ...d,
  categoryId: cat.id,
  method: cat.defaultMethod,
  usefulLifeMonths: String(cat.defaultUsefulLifeMonths),
  taxUsefulLifeMonths: String(cat.taxUsefulLifeMonths),
});

const money = (v: string): string => parseMoneyInput(v).toFixed(2);
const intOrNaN = (v: string): number => (/^\d+$/.test(v.trim()) ? Number(v) : Number.NaN);

/** Маягтын төлөвийг гэрээний AssetInput болгох (zod-д өгөхөөс өмнө) */
export function toAssetInput(d: AssetDraft): Record<string, unknown> {
  return {
    code: d.code,
    name: d.name,
    categoryId: d.categoryId,
    acquisitionDate: d.acquisitionDate,
    inServiceDate: d.inServiceDate,
    cost: money(d.cost),
    salvageValue: money(d.salvageValue),
    method: d.method,
    decliningFactor: d.method === 'declining_balance' ? d.decliningFactor.trim() : '2',
    usefulLifeMonths: intOrNaN(d.usefulLifeMonths),
    taxUsefulLifeMonths: intOrNaN(d.taxUsefulLifeMonths),
    openingAccumulatedDepreciation: money(d.openingAccumulatedDepreciation),
    openingTaxAccumulatedDepreciation: money(d.openingTaxAccumulatedDepreciation),
    openingPeriod: d.openingPeriod || null,
    location: d.location.trim() || null,
    responsiblePerson: d.responsiblePerson.trim() || null,
    description: d.description.trim() || null,
  };
}

export type AssetParseResult =
  | { ok: true; data: AssetInput }
  | { ok: false; errors: Partial<Record<keyof AssetDraft, string>> };

export function parseAssetDraft(d: AssetDraft): AssetParseResult {
  const r = AssetInput.safeParse(toAssetInput(d));
  if (r.success) return { ok: true, data: r.data };
  const errors: Partial<Record<keyof AssetDraft, string>> = {};
  for (const issue of r.error.issues) {
    const key = issue.path[0] as keyof AssetDraft | undefined;
    if (key && !errors[key]) errors[key] = issue.message;
  }
  if (Object.keys(errors).length === 0) errors.name = 'Маягтыг дахин шалгана уу';
  return { ok: false, errors };
}

/** Олз (+) / гарз (−) = борлуулсан үнэ − цэвэр дүн. Актлах үед борлуулалтын орлого 0. */
export function disposalGainLoss(netBookValue: string, proceeds: string, type: DisposalType): string {
  const p = type === 'sale' ? parseMoneyInput(proceeds) : new Decimal(0);
  return p.minus(new Decimal(netBookValue || 0)).toFixed(2);
}

/** Сарын тоог жилээр: 60 -> "5 жил", 66 -> "5 жил 6 сар", 8 -> "8 сар" */
export function yearsHint(months: string | number): string {
  const m = typeof months === 'number' ? months : intOrNaN(months);
  if (!Number.isFinite(m) || m <= 0) return '';
  const y = Math.floor(m / 12);
  const r = m % 12;
  if (y === 0) return `${r} сар`;
  return r === 0 ? `${y} жил` : `${y} жил ${r} сар`;
}

/** Сарын элэгдэл бодох анхдагч сар: сүүлийн бодогдсон сарын дараагийнх, байхгүй бол fallback */
export function nextRunPeriod(
  runs: { year: number; month: number; status: string }[],
  fallback: { year: number; month: number },
): { year: number; month: number } {
  const posted = runs.filter((r) => r.status === 'posted');
  if (posted.length === 0) return fallback;
  const last = Math.max(...posted.map((r) => r.year * 12 + r.month - 1)) + 1;
  return { year: Math.floor(last / 12), month: (last % 12) + 1 };
}

export const periodLabel = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;
