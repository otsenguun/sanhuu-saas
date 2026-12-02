import Decimal from 'decimal.js';
import { SubscriptionStatusLabel, type BillingPlan, type BillingReceipt, type BillingReceiptStatus, type SubscriptionInfo } from '@sanhuu/shared';

/** Сүүлийн хэдэн хоногт анхааруулгын өнгөөр харуулах */
export const SUBSCRIPTION_WARNING_DAYS = 7;

export const READ_ONLY_BANNER = 'Захиалгын хугацаа дууссан — зөвхөн унших горим';

export type BadgeTone = 'gray' | 'blue' | 'green' | 'amber' | 'red';

export type SubscriptionBadgeState = {
  label: string;
  tone: BadgeTone;
  /** Анхааруулах (сүүлийн 7 хоног, grace, read_only) */
  warning: boolean;
  /** Бичих эрхгүй (read_only/cancelled) */
  readOnly: boolean;
  /** Tooltip */
  title: string;
};

/**
 * Толгойн badge-ийн төлөв. Захиалгагүй (billing-ээс өмнөх) компани эсвэл өгөгдөл ирээгүй бол null.
 * trialing/active: хэвийн өнгө, сүүлийн 7 хоногт amber; past_due/grace: amber; read_only/cancelled: red.
 */
export function subscriptionBadgeState(info: SubscriptionInfo | null | undefined): SubscriptionBadgeState | null {
  const sub = info?.subscription;
  if (!info || !sub) return null;
  const days = info.daysLeft ?? 0;
  const statusLabel = SubscriptionStatusLabel[sub.status];
  const daysText = `${days} хоног үлдсэн`;
  const plan = sub.plan.name;
  switch (sub.status) {
    case 'trialing':
    case 'active': {
      const warning = days <= SUBSCRIPTION_WARNING_DAYS;
      return {
        label: `${statusLabel} · ${daysText}`,
        tone: warning ? 'amber' : sub.status === 'trialing' ? 'blue' : 'green',
        warning,
        readOnly: false,
        title: `${plan} багц — ${statusLabel.toLowerCase()}, ${daysText}`,
      };
    }
    case 'past_due':
    case 'grace':
      return {
        label: `${statusLabel} · ${daysText}`,
        tone: 'amber',
        warning: true,
        readOnly: false,
        title: `Захиалгын хугацаа дууссан. ${daysText} дараа зөвхөн унших горимд шилжинэ.`,
      };
    case 'read_only':
    case 'cancelled':
      return { label: statusLabel, tone: 'red', warning: true, readOnly: true, title: READ_ONLY_BANNER };
  }
}

/** Жилээр төлөхөд хэмнэх дүн ба хувь (12 × сарын үнэ − жилийн үнэ) */
export function yearlySavings(plan: Pick<BillingPlan, 'monthlyPrice' | 'yearlyPrice'>): { amount: string; percent: number } {
  const full = new Decimal(plan.monthlyPrice).times(12);
  const amount = Decimal.max(0, full.minus(plan.yearlyPrice));
  const percent = full.isZero() ? 0 : amount.div(full).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return { amount: amount.toFixed(2), percent };
}

/** QPay QR зураг: base64 (угтваргүй) → data URL. PNG гэж заасан ч mock SVG илгээдэг тул эхний байтаар таньна. */
export function qrImageSrc(base64: string | null | undefined): string | null {
  if (!base64) return null;
  if (base64.startsWith('data:')) return base64;
  const mime = base64.startsWith('PHN2') || base64.startsWith('PD94') ? 'image/svg+xml' : 'image/png';
  return `data:${mime};base64,${base64}`;
}

export const BILLING_RECEIPT_STATUS_UI: Record<BillingReceiptStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: 'Илгээж байна', tone: 'amber' },
  issued: { label: 'Баримт гарсан', tone: 'green' },
  failed: { label: 'Алдаатай', tone: 'red' },
  disabled: { label: 'Баримтгүй', tone: 'gray' },
};

export const BILLING_RECEIPT_TYPE_LABEL = { B2B_RECEIPT: 'Байгууллага', B2C_RECEIPT: 'Хувь хүн' } as const;

/** Төлөгдсөн нэхэмжлэхийн e-barimt төлөв (ebarimt байхгүй бол null) */
export const billingReceiptBadge = (r: BillingReceipt | null | undefined) => (r ? BILLING_RECEIPT_STATUS_UI[r.status] : null);

/** "Баримт харах" зөвхөн гарсан баримтад */
export const canViewBillingReceipt = (r: BillingReceipt | null | undefined): boolean => r?.status === 'issued';
