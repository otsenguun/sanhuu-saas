import { AdminManualPaymentInput, type BillingPeriod, type BillingPlan, type MeResponse } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import type { BadgeTone } from './subscription';
import { parseMoneyInput } from './money-input';

/** Платформын админ самбарт хандах эрх: цорын ганц эх сурвалж нь MeResponse */
export type AdminAccess = 'loading' | 'denied' | 'needs-mfa' | 'ok';

export function adminAccess(me: Pick<MeResponse, 'isPlatformAdmin' | 'mfaEnabled'> | null | undefined): AdminAccess {
  if (!me) return 'loading';
  if (!me.isPlatformAdmin) return 'denied';
  if (!me.mfaEnabled) return 'needs-mfa';
  return 'ok';
}

export const STATUS_TONE: Record<string, BadgeTone> = {
  trialing: 'blue',
  active: 'green',
  past_due: 'amber',
  grace: 'amber',
  read_only: 'red',
  cancelled: 'gray',
};

export const PROVIDER_LABEL: Record<string, string> = { manual: 'Гараар (банк)', qpay: 'QPay' };
export const INVOICE_STATUS_LABEL: Record<string, string> = { paid: 'Төлөгдсөн', pending: 'Хүлээгдэж буй', expired: 'Хугацаа дууссан', cancelled: 'Цуцлагдсан' };

/** Багц + хугацаанаас үнийг урьдчилан бөглөнө */
export function planAmount(plan: Pick<BillingPlan, 'monthlyPrice' | 'yearlyPrice'> | undefined, period: BillingPeriod): string {
  if (!plan) return '';
  return period === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
}

export type ManualPaymentForm = { planCode: string; period: BillingPeriod; amount: string; paidAt: string; reference: string; note: string };
export type ManualPaymentErrors = Partial<Record<keyof ManualPaymentForm, string>>;

/** Формыг гэрээний schema-аар шалгаж, API-ийн оролт болгоно */
export function validateManualPayment(
  f: ManualPaymentForm,
): { ok: true; input: AdminManualPaymentInput } | { ok: false; errors: ManualPaymentErrors } {
  const errors: ManualPaymentErrors = {};
  if (!f.planCode) errors.planCode = 'Багц сонгоно уу';
  const amount = parseMoneyInput(f.amount);
  if (!f.amount.trim() || amount.lte(0)) errors.amount = 'Дүн 0-ээс их байна';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.paidAt)) errors.paidAt = 'Төлсөн огноог оруулна уу';
  if (f.reference.trim().length < 3) errors.reference = 'Гүйлгээний дугаар дор хаяж 3 тэмдэгт';
  if (Object.keys(errors).length) return { ok: false, errors };
  const parsed = AdminManualPaymentInput.safeParse({
    planCode: f.planCode,
    period: f.period,
    amount: new Decimal(amount).toFixed(2),
    paidAt: f.paidAt,
    reference: f.reference.trim(),
    note: f.note.trim(),
  });
  if (!parsed.success) return { ok: false, errors: { reference: parsed.error.issues[0]?.message ?? 'Буруу утга' } };
  return { ok: true, input: parsed.data };
}

/** Админ үйлдлийн meta-г нэг мөр текст болгоно (журналд харуулах) */
export function summarizeAdminMeta(meta: Record<string, unknown> | null): string {
  if (!meta) return '';
  return Object.entries(meta)
    .filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(' · ');
}
