import {
  type BillingInvoice,
  type BillingInvoiceDetail,
  BillingModuleCode,
  type BillingPlan,
  type BillingReceipt,
  type CompanyRole,
  type CompanySubscription,
  QpayDeeplink,
} from '@sanhuu/shared';
import type { billingInvoices, billingReceipts, plans, subscriptions } from '../../db/schema';
import type { SubscriptionState } from './domain/lifecycle';

/** Захиалга сунгах (QPay checkout) — зөвхөн эзэмшигч */
export const BILLING_CHECKOUT_ROLES: CompanyRole[] = ['owner'];
/** Нэхэмжлэх, төлбөрийн түүх харах */
export const BILLING_INVOICE_READ_ROLES: CompanyRole[] = ['owner', 'chief_accountant'];

export const INVOICE_NOT_FOUND = 'Нэхэмжлэх олдсонгүй';
export const PLAN_NOT_FOUND = 'Багц олдсонгүй';

export type PlanRow = typeof plans.$inferSelect;
export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type InvoiceRow = typeof billingInvoices.$inferSelect;
export type ReceiptRow = typeof billingReceipts.$inferSelect;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export const toPlanDto = (p: PlanRow): BillingPlan => ({
  id: p.id,
  code: p.code,
  name: p.name,
  description: p.description,
  monthlyPrice: p.monthlyPrice,
  yearlyPrice: p.yearlyPrice,
  maxUsers: p.maxUsers,
  maxCompanies: p.maxCompanies,
  // DB-д гараар нэмсэн танигдахгүй кодыг гэрээнд гаргахгүй
  modules: p.modules.filter((m): m is BillingModuleCode => BillingModuleCode.safeParse(m).success),
});

/** `state` — огноогоор тооцсон бодит төлөв (resolveState) */
export const toSubscriptionDto = (s: SubscriptionRow, plan: PlanRow, state: SubscriptionState): CompanySubscription => ({
  id: s.id,
  status: state.status,
  plan: toPlanDto(plan),
  period: s.period,
  currentPeriodStart: iso(s.currentPeriodStart),
  currentPeriodEnd: iso(s.currentPeriodEnd),
  trialEndsAt: iso(s.trialEndsAt),
  graceEndsAt: state.status === 'grace' || state.status === 'read_only' ? iso(state.graceEndsAt) : null,
});

export const toReceiptDto = (r: ReceiptRow | null | undefined): BillingReceipt | null =>
  r
    ? {
        status: r.status,
        type: r.type === 'B2B_RECEIPT' || r.type === 'B2C_RECEIPT' ? r.type : null,
        ddtd: r.receiptId,
        lottery: r.lottery,
        qrData: r.qrData,
        issuedAt: iso(r.issuedAt),
        error: r.lastError,
      }
    : null;

export const toInvoiceDto = (
  inv: InvoiceRow,
  plan: Pick<PlanRow, 'code' | 'name'>,
  receipt?: ReceiptRow | null,
): BillingInvoice => ({
  id: inv.id,
  number: inv.number,
  planCode: plan.code,
  planName: plan.name,
  period: inv.period,
  amount: inv.amount,
  status: inv.status,
  createdAt: inv.createdAt.toISOString(),
  expiresAt: iso(inv.expiresAt),
  paidAt: iso(inv.paidAt),
  ebarimt: toReceiptDto(receipt),
});

/** QR/deeplink-ийг зөвхөн төлөх боломжтой (pending) үед буцаана */
export const toInvoiceDetailDto = (
  inv: InvoiceRow,
  plan: Pick<PlanRow, 'code' | 'name'>,
  receipt?: ReceiptRow | null,
): BillingInvoiceDetail => {
  const payable = inv.status === 'pending';
  return {
    ...toInvoiceDto(inv, plan, receipt),
    qrText: payable ? inv.qrText : null,
    qrImage: payable ? inv.qrImage : null,
    paymentUrl: payable ? inv.paymentUrl : null,
    deeplinks: payable ? parseDeeplinks(inv.deeplinks) : [],
  };
};

function parseDeeplinks(value: unknown): QpayDeeplink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const r = QpayDeeplink.safeParse(v);
    return r.success ? [r.data] : [];
  });
}
