import {
  GRACE_DAYS,
  TRIAL_DAYS,
  TRIAL_PLAN_CODE,
  type BillingModuleCode,
  type BillingPeriod,
  type BillingPlan,
  type CompanySubscription,
  type QpayDeeplink,
  type SubscriptionInfo,
  type SubscriptionStatus,
} from '@sanhuu/shared';

/**
 * Mock billing-ийн цэвэр логик (гэрээний дүрмийг дуурайна): туршилт, grace, read_only шилжилт,
 * үлдсэн хоног, төлбөр орсны дараах сунгалт. Цаг (`now`) гаднаас өгөгдөнө — тестэд удирдах боломжтой.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

const STARTER_MODULES: BillingModuleCode[] = ['ledger', 'treasury', 'partners', 'ebarimt', 'reports'];
const ALL_MODULES: BillingModuleCode[] = [...STARTER_MODULES, 'inventory', 'fixed_assets', 'payroll'];

export const MOCK_PLANS: BillingPlan[] = [
  {
    id: '7a1d0c52-0001-4b3e-9a11-000000000001',
    code: 'starter',
    name: 'Эхлэл',
    description: 'Жижиг байгууллага, хувиараа хөдөлмөр эрхлэгчдэд',
    monthlyPrice: '49000.00',
    yearlyPrice: '490000.00',
    maxUsers: 2,
    maxCompanies: 1,
    modules: STARTER_MODULES,
  },
  {
    id: '7a1d0c52-0002-4b3e-9a11-000000000002',
    code: 'business',
    name: 'Бизнес',
    description: 'Өсөн нэмэгдэж буй жижиг, дунд бизнест',
    monthlyPrice: '99000.00',
    yearlyPrice: '990000.00',
    maxUsers: 5,
    maxCompanies: 3,
    modules: ALL_MODULES,
  },
  {
    id: '7a1d0c52-0003-4b3e-9a11-000000000003',
    code: 'office',
    name: 'Нягтлангийн оффис',
    description: 'Олон компанийн санхүүг хөтөлдөг нягтлан, аутсорсинг оффист',
    monthlyPrice: '199000.00',
    yearlyPrice: '1990000.00',
    maxUsers: null,
    maxCompanies: null,
    modules: ALL_MODULES,
  },
];

export const findPlan = (code: string): BillingPlan | undefined => MOCK_PLANS.find((p) => p.code === code);

export const planPrice = (plan: BillingPlan, period: BillingPeriod): string =>
  period === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;

const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * DAY_MS);

/** Сар/жил нэмнэ (UTC; сарын сүүлийн өдрийг хэтрүүлбэл JS-ийн дүрмээр дараагийн сар руу шилжинэ) */
export function addPeriod(d: Date, period: BillingPeriod): Date {
  const r = new Date(d.getTime());
  if (period === 'yearly') r.setUTCFullYear(r.getUTCFullYear() + 1);
  else r.setUTCMonth(r.getUTCMonth() + 1);
  return r;
}

/** Компани үүсэхэд: 30 хоногийн туршилт (Бизнес багц) */
export function newTrialSubscription(id: string, now: Date, trialDays = TRIAL_DAYS): CompanySubscription {
  const end = addDays(now, trialDays).toISOString();
  return {
    id,
    status: 'trialing',
    plan: findPlan(TRIAL_PLAN_CODE)!,
    period: null,
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: end,
    trialEndsAt: end,
    graceEndsAt: null,
  };
}

const RUNNING: SubscriptionStatus[] = ['trialing', 'active', 'past_due'];

/**
 * Хугацааны дагуу төлөвийг шинэчилнэ (mutate хийхгүй, шинэ объект):
 * trialing/active/past_due хугацаа дууссан → grace (+7 хоног) → read_only.
 */
export function advanceSubscription(sub: CompanySubscription, now: Date): CompanySubscription {
  let s = sub;
  if (RUNNING.includes(s.status) && s.currentPeriodEnd && new Date(s.currentPeriodEnd) <= now) {
    s = { ...s, status: 'grace', graceEndsAt: addDays(new Date(s.currentPeriodEnd), GRACE_DAYS).toISOString() };
  }
  if (s.status === 'grace' && s.graceEndsAt && new Date(s.graceEndsAt) <= now) {
    s = { ...s, status: 'read_only' };
  }
  return s;
}

export const canWriteStatus = (status: SubscriptionStatus): boolean => status !== 'read_only' && status !== 'cancelled';

const ceilDays = (until: string | null, now: Date): number =>
  until ? Math.max(0, Math.ceil((new Date(until).getTime() - now.getTime()) / DAY_MS)) : 0;

/** GET /billing/subscription-ийн хариу */
export function subscriptionInfo(sub: CompanySubscription | null, now: Date): SubscriptionInfo {
  if (!sub) return { subscription: null, canWrite: true, daysLeft: null, modules: null };
  const s = advanceSubscription(sub, now);
  let daysLeft = 0;
  if (RUNNING.includes(s.status)) daysLeft = ceilDays(s.currentPeriodEnd, now);
  else if (s.status === 'grace') daysLeft = ceilDays(s.graceEndsAt, now);
  return { subscription: s, canWrite: canWriteStatus(s.status), daysLeft, modules: s.plan.modules };
}

/**
 * Төлбөр орсны дараа: active, багц солигдоно, хугацаа max(одоо, currentPeriodEnd)-ээс 1 сар / 1 жилээр сунгагдана.
 * (Хугацаа дуусахаас өмнө сунгавал хуримтлагдана; туршилтын үлдсэн хоног ч хадгалагдана.)
 */
export function extendSubscription(
  sub: CompanySubscription,
  plan: BillingPlan,
  period: BillingPeriod,
  now: Date,
): CompanySubscription {
  const end = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : now;
  const base = end > now ? end : now;
  return {
    ...sub,
    status: 'active',
    plan,
    period,
    currentPeriodStart: base.toISOString(),
    currentPeriodEnd: addPeriod(base, period).toISOString(),
    graceEndsAt: null,
  };
}

/** Нэхэмжлэхийн дугаар: "ТН-2026-000001" */
export const formatBillingInvoiceNumber = (year: string | number, seq: number): string =>
  `ТН-${year}-${String(seq).padStart(6, '0')}`;

/* ---------------- Хуурамч QR, deeplink ---------------- */

/** Тогтмол seed-ээс псевдо-санамсаргүй тоо (QR-ийн хээ id бүрт өөр, гэхдээ тогтвортой) */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** QR-тай төстэй SVG (уншигдахгүй — зөвхөн mock) → base64 (`data:` угтваргүй, гэрээтэй адил) */
export function fakeQrImageBase64(seed: string): string {
  const n = 25;
  const cell = 8;
  const rnd = seededRandom(seed);
  const finder = (x: number, y: number) =>
    `<rect x="${x * cell}" y="${y * cell}" width="${7 * cell}" height="${7 * cell}" fill="#0f172a"/>` +
    `<rect x="${(x + 1) * cell}" y="${(y + 1) * cell}" width="${5 * cell}" height="${5 * cell}" fill="#fff"/>` +
    `<rect x="${(x + 2) * cell}" y="${(y + 2) * cell}" width="${3 * cell}" height="${3 * cell}" fill="#0f172a"/>`;
  const inFinder = (x: number, y: number) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
  let cells = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!inFinder(x, y) && rnd() < 0.5) cells += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}"/>`;
    }
  }
  const size = n * cell;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -16 ${size + 32} ${size + 32}" width="${size + 32}" height="${size + 32}">` +
    `<rect x="-16" y="-16" width="${size + 32}" height="${size + 32}" fill="#fff"/>` +
    `<g fill="#0f172a">${cells}</g>${finder(0, 0)}${finder(n - 7, 0)}${finder(0, n - 7)}</svg>`;
  return btoa(svg);
}

const BANKS: [name: string, description: string, scheme: string][] = [
  ['Khan bank', 'Хаан банк', 'khanbank'],
  ['Golomt bank', 'Голомт банк', 'golomtbank'],
  ['Trade and Development bank', 'Худалдаа хөгжлийн банк', 'tdbbank'],
  ['Xac bank', 'Хас банк', 'xacbank'],
  ['State bank', 'Төрийн банк', 'statebank'],
  ['Social Pay', 'Голомт банкны Social Pay', 'socialpay-payment'],
  ['Most money', 'МОСТ мони', 'most'],
];

export function fakeDeeplinks(qrText: string): QpayDeeplink[] {
  return BANKS.map(([name, description, scheme]) => ({
    name,
    description,
    logo: null,
    link: `${scheme}://q?qPay_QRcode=${encodeURIComponent(qrText)}`,
  }));
}

/** Mock API-ийн method нэрээс бичих үйлдлийн модуль (null = модульд хамаарахгүй) */
export function writeModuleOf(method: string): BillingModuleCode | null {
  if (/^(get|list|preview|export|download)/.test(method)) return null;
  if (/Warehouse|Item|Inventory|Stock/.test(method)) return 'inventory';
  if (/Asset|Depreciation|FixedAsset/.test(method)) return 'fixed_assets';
  if (/Payroll|Employee|Payslip/.test(method)) return 'payroll';
  return null;
}
