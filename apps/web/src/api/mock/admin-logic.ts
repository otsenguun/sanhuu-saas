import Decimal from 'decimal.js';
import {
  AdminChangePlanInput,
  AdminExtendInput,
  AdminManualPaymentInput,
  AuditAction,
  type AdminCompanyDetail,
  type AdminCompanyQuery,
  type AdminCompanyRow,
  type AdminOverview,
  type AdminUserQuery,
  type AdminUserRow,
  type BillingInvoiceDetail,
  type CompanySubscription,
  type Paginated,
} from '@sanhuu/shared';
import { ApiRequestError } from '../errors';
import { DAY_MS, addPeriod, advanceSubscription, extendSubscription, findPlan, formatBillingInvoiceNumber, newTrialSubscription } from './billing-logic';

/**
 * Mock платформын админ (Iteration 16): backend-ийн гэрээг санах ойн өгөгдөл дээр дуурайна.
 * mock-api.ts-ийн MockDb-тэй бүтцийн хувьд нийцдэг (circular import-оос зайлсхийж хамгийн бага төрлөөр).
 */

export type AdminMockUser = {
  id: string;
  email: string;
  fullName: string;
  mfa?: { enabled: boolean; recoveryCodes: string[]; enabledAt: string | null; secret: string };
  isActive?: boolean;
  isPlatformAdmin?: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
};

export type AdminStoredInvoice = BillingInvoiceDetail & { provider?: string; reference?: string };

export type AdminMockCompany = {
  id: string;
  name: string;
  registrationNumber: string;
  isVatPayer: boolean;
  members: { userId: string; role: string }[];
  entries: { createdAt: string }[];
  subscription: CompanySubscription | null;
  billingInvoices: AdminStoredInvoice[];
  audit?: { at: string; action: string; userEmail: string | null; meta: Record<string, unknown> | null }[];
  createdAt?: string;
};

export type AdminDb = { users: AdminMockUser[]; companies: AdminMockCompany[]; billingSeq: Record<string, number> };

export type AdminCtx = {
  db: AdminDb;
  now: Date;
  /** Нэвтэрсэн админ */
  actor: AdminMockUser;
  /** company audit-д admin.* мөр бичнэ */
  audit: (c: AdminMockCompany, action: string, meta: Record<string, unknown>) => void;
  /** demo хэрэглэгчийн 2FA/админ тооцоо mock-api-аас дамжина */
  userFlags: (u: AdminMockUser) => { isPlatformAdmin: boolean; mfaEnabled: boolean };
};

const fail = (status: number, message: string | string[]): never => {
  throw new ApiRequestError(status, message);
};

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) return fail(400, [...new Set(r.error.issues.map((i) => i.message))]);
  return r.data;
}

const paginate = <T>(items: T[], page = 1, pageSize = 50): Paginated<T> => {
  const p = Math.max(1, Math.floor(page));
  const size = Math.min(200, Math.max(1, Math.floor(pageSize)));
  return { items: items.slice((p - 1) * size, p * size), total: items.length, page: p, pageSize: size };
};

const sub = (c: AdminMockCompany, now: Date): CompanySubscription | null => (c.subscription ? advanceSubscription(c.subscription, now) : null);
const endsAt = (s: CompanySubscription | null): string | null => (s ? (s.status === 'trialing' ? s.trialEndsAt : s.currentPeriodEnd) : null);
const PAYING = ['active', 'past_due', 'grace'];

function toRow(c: AdminMockCompany, ctx: AdminCtx): AdminCompanyRow {
  const s = sub(c, ctx.now);
  const owner = c.members.find((m) => m.role === 'owner');
  const since = ctx.now.getTime() - 30 * DAY_MS;
  return {
    id: c.id,
    name: c.name,
    registrationNumber: c.registrationNumber,
    createdAt: c.createdAt ?? s?.currentPeriodStart ?? ctx.now.toISOString(),
    ownerEmail: ctx.db.users.find((u) => u.id === owner?.userId)?.email ?? null,
    memberCount: c.members.length,
    planCode: s?.plan.code ?? null,
    planName: s?.plan.name ?? null,
    status: s?.status ?? null,
    endsAt: endsAt(s),
    activity30d: c.entries.filter((e) => new Date(e.createdAt).getTime() >= since).length + (c.audit ?? []).filter((a) => new Date(a.at).getTime() >= since).length,
  };
}

export function adminOverview(ctx: AdminCtx): AdminOverview {
  const { db, now } = ctx;
  const byStatus: Record<string, number> = {};
  const byPlan = new Map<string, { planCode: string; planName: string; count: number }>();
  let mrr = new Decimal(0);
  const trials: AdminOverview['trialsEndingSoon'] = [];
  let payCount = 0;
  let payAmount = new Decimal(0);
  const since = now.getTime() - 30 * DAY_MS;
  for (const c of db.companies) {
    const s = sub(c, now);
    if (s) {
      byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
      if (PAYING.includes(s.status)) {
        const e = byPlan.get(s.plan.code) ?? { planCode: s.plan.code, planName: s.plan.name, count: 0 };
        e.count++;
        byPlan.set(s.plan.code, e);
        mrr = mrr.plus(s.period === 'yearly' ? new Decimal(s.plan.yearlyPrice).div(12) : s.plan.monthlyPrice);
      }
      if (s.status === 'trialing' && s.trialEndsAt) {
        const t = new Date(s.trialEndsAt).getTime();
        if (t > now.getTime() && t <= now.getTime() + 7 * DAY_MS) trials.push({ companyId: c.id, companyName: c.name, trialEndsAt: s.trialEndsAt });
      }
    }
    for (const i of c.billingInvoices)
      if (i.status === 'paid' && i.paidAt && new Date(i.paidAt).getTime() >= since) {
        payCount++;
        payAmount = payAmount.plus(i.amount);
      }
  }
  const created = (c: AdminMockCompany) => new Date(c.createdAt ?? sub(c, now)?.currentPeriodStart ?? now).getTime();
  return {
    companies: db.companies.length,
    users: db.users.length,
    byStatus,
    byPlan: [...byPlan.values()],
    mrr: mrr.toFixed(2),
    trialsEndingSoon: trials.sort((a, b) => a.trialEndsAt.localeCompare(b.trialEndsAt)),
    payments30d: { count: payCount, amount: payAmount.toFixed(2) },
    newCompanies30d: db.companies.filter((c) => created(c) >= since).length,
  };
}

export function adminListCompanies(ctx: AdminCtx, q: Partial<AdminCompanyQuery>): Paginated<AdminCompanyRow> {
  const term = q.search?.trim().toLowerCase();
  let rows = ctx.db.companies.map((c) => toRow(c, ctx));
  if (term) rows = rows.filter((r) => r.name.toLowerCase().includes(term) || r.registrationNumber.includes(term) || (r.ownerEmail ?? '').toLowerCase().includes(term));
  if (q.status) rows = rows.filter((r) => r.status === q.status);
  if (q.planCode) rows = rows.filter((r) => r.planCode === q.planCode);
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return paginate(rows, q.page, q.pageSize);
}

const findCompany = (ctx: AdminCtx, id: string): AdminMockCompany => ctx.db.companies.find((c) => c.id === id) ?? fail(404, 'Компани олдсонгүй');

export function adminCompanyDetail(ctx: AdminCtx, id: string): AdminCompanyDetail {
  const c = findCompany(ctx, id);
  const s = sub(c, ctx.now);
  return {
    ...toRow(c, ctx),
    period: s?.period ?? null,
    graceEndsAt: s?.graceEndsAt ?? null,
    members: c.members.map((m) => {
      const u = ctx.db.users.find((x) => x.id === m.userId);
      return { userId: m.userId, email: u?.email ?? '', fullName: u?.fullName ?? '', role: m.role };
    }),
    invoices: c.billingInvoices.map((i) => ({
      id: i.id,
      number: i.number,
      planCode: i.planCode,
      period: i.period,
      amount: i.amount,
      status: i.status,
      paidAt: i.paidAt,
      provider: i.provider ?? (i.status === 'paid' ? 'qpay' : null),
      reference: i.reference ?? null,
    })),
    adminActions: (c.audit ?? [])
      .filter((a) => a.action.startsWith('admin.'))
      .slice(0, 20)
      .map((a) => ({ at: a.at, action: a.action, byEmail: a.userEmail, meta: a.meta })),
  };
}

export function adminExtend(ctx: AdminCtx, id: string, input: unknown): AdminCompanyDetail {
  const data = parse(AdminExtendInput, input);
  const c = findCompany(ctx, id);
  const s = sub(c, ctx.now) ?? fail(409, 'Компанид захиалга байхгүй');
  const before = { status: s.status, endsAt: endsAt(s) };
  const base = s.status === 'trialing' ? new Date(s.trialEndsAt ?? ctx.now) : new Date(Math.max(ctx.now.getTime(), new Date(s.currentPeriodEnd ?? ctx.now).getTime()));
  const end = new Date(base.getTime() + data.days * DAY_MS).toISOString();
  c.subscription =
    s.status === 'trialing'
      ? { ...s, trialEndsAt: end, currentPeriodEnd: end }
      : { ...s, status: 'active', currentPeriodEnd: end, graceEndsAt: null };
  ctx.audit(c, AuditAction.adminExtend, { days: data.days, reason: data.reason, before, after: { status: c.subscription.status, endsAt: end } });
  return adminCompanyDetail(ctx, id);
}

export function adminChangePlan(ctx: AdminCtx, id: string, input: unknown): AdminCompanyDetail {
  const data = parse(AdminChangePlanInput, input);
  const c = findCompany(ctx, id);
  const plan = findPlan(data.planCode) ?? fail(404, 'Багц олдсонгүй');
  const s = sub(c, ctx.now) ?? fail(409, 'Компанид захиалга байхгүй');
  c.subscription = { ...s, plan };
  ctx.audit(c, AuditAction.adminChangePlan, { from: s.plan.code, to: plan.code, reason: data.reason });
  return adminCompanyDetail(ctx, id);
}

export function adminManualPayment(ctx: AdminCtx, id: string, input: unknown): AdminCompanyDetail {
  const data = parse(AdminManualPaymentInput, input);
  const c = findCompany(ctx, id);
  const plan = findPlan(data.planCode) ?? fail(404, 'Багц олдсонгүй');
  for (const co of ctx.db.companies)
    if (co.billingInvoices.some((i) => i.provider === 'manual' && i.reference === data.reference)) fail(409, 'Энэ гүйлгээний дугаар аль хэдийн бүртгэгдсэн байна');
  const year = String(ctx.now.getUTCFullYear());
  const seq = (ctx.db.billingSeq[year] ?? 0) + 1;
  ctx.db.billingSeq[year] = seq;
  const paidAt = `${data.paidAt}T12:00:00.000Z`;
  const invoice: AdminStoredInvoice = {
    id: crypto.randomUUID(),
    number: formatBillingInvoiceNumber(year, seq),
    planCode: plan.code,
    planName: plan.name,
    period: data.period,
    amount: data.amount,
    status: 'paid',
    createdAt: ctx.now.toISOString(),
    expiresAt: null,
    paidAt,
    ebarimt: null,
    qrText: null,
    qrImage: null,
    paymentUrl: null,
    deeplinks: [],
    provider: 'manual',
    reference: data.reference,
  };
  c.billingInvoices.unshift(invoice);
  const base = c.subscription ? advanceSubscription(c.subscription, ctx.now) : { ...newTrialSubscription(crypto.randomUUID(), ctx.now, 0), period: null };
  c.subscription = extendSubscription(base, plan, data.period, ctx.now);
  ctx.audit(c, AuditAction.adminManualPayment, { planCode: plan.code, period: data.period, amount: data.amount, reference: data.reference, note: data.note, endsAt: addPeriod(new Date(c.subscription.currentPeriodStart!), data.period).toISOString() });
  return adminCompanyDetail(ctx, id);
}

function toUserRow(u: AdminMockUser, ctx: AdminCtx): AdminUserRow {
  const flags = ctx.userFlags(u);
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    isActive: u.isActive ?? true,
    isPlatformAdmin: flags.isPlatformAdmin,
    mfaEnabled: flags.mfaEnabled,
    companyCount: ctx.db.companies.filter((c) => c.members.some((m) => m.userId === u.id)).length,
    createdAt: u.createdAt ?? '2026-01-01T00:00:00.000Z',
    lastLoginAt: u.lastLoginAt ?? null,
  };
}

export function adminListUsers(ctx: AdminCtx, q: Partial<AdminUserQuery>): Paginated<AdminUserRow> {
  const term = q.search?.trim().toLowerCase();
  let rows = ctx.db.users.map((u) => toUserRow(u, ctx));
  if (term) rows = rows.filter((r) => r.email.toLowerCase().includes(term) || r.fullName.toLowerCase().includes(term));
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return paginate(rows, q.page, q.pageSize);
}

const findUser = (ctx: AdminCtx, id: string): AdminMockUser => ctx.db.users.find((u) => u.id === id) ?? fail(404, 'Хэрэглэгч олдсонгүй');
const auditUserCompanies = (ctx: AdminCtx, u: AdminMockUser, action: string) => {
  for (const c of ctx.db.companies) if (c.members.some((m) => m.userId === u.id)) ctx.audit(c, action, { userId: u.id, email: u.email });
};

export function adminSetUserActive(ctx: AdminCtx, id: string, active: boolean): AdminUserRow {
  const u = findUser(ctx, id);
  if (!active && u.id === ctx.actor.id) fail(400, 'Өөрийгөө идэвхгүй болгох боломжгүй');
  u.isActive = active;
  auditUserCompanies(ctx, u, active ? AuditAction.adminUserActivate : AuditAction.adminUserDeactivate);
  return toUserRow(u, ctx);
}

export function adminResetMfa(ctx: AdminCtx, id: string): AdminUserRow {
  const u = findUser(ctx, id);
  // demo хэрэглэгчийн "2FA идэвхтэй" тугийг mock-д унтраахын тулд тодорхой утга тавина
  u.mfa = { enabled: false, recoveryCodes: [], enabledAt: null, secret: '' };
  auditUserCompanies(ctx, u, AuditAction.adminUserResetMfa);
  return toUserRow(u, ctx);
}
