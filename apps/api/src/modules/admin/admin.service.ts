import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AdminChangePlanInput,
  type AdminCompanyDetail,
  type AdminCompanyQuery,
  type AdminCompanyRow,
  type AdminExtendInput,
  type AdminManualPaymentInput,
  type AdminOverview,
  type AdminUserQuery,
  type AdminUserRow,
  AuditAction,
  type BillingPeriod,
  type SubscriptionStatus,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, count, desc, eq, gte, inArray, lte, or, type SQL, sql } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import {
  auditLog,
  billingInvoices,
  billingPayments,
  companies,
  companyUsers,
  mfaRecoveryCodes,
  plans,
  refreshTokens,
  subscriptions,
  users,
} from '../../db/schema';
import { journalEntries } from '../../db/schema/ledger';
import { AuditService } from '../../platform/audit/audit.service';
import { BillingClock } from '../billing/billing-clock';
import { nextInvoiceSeq } from '../billing/billing-invoices.service';
import { BillingReceiptsService } from '../billing/billing-receipts.service';
import { PLAN_NOT_FOUND } from '../billing/billing.common';
import { addDays } from '../billing/domain/period';
import { formatInvoiceNumber, ubYear } from '../billing/domain/period';
import { SubscriptionsService } from '../billing/subscriptions.service';

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

const DAY30 = 30 * 24 * 60 * 60 * 1000;
const PAID_STATUSES: SubscriptionStatus[] = ['active', 'past_due', 'grace'];
const COMPANY_NOT_FOUND = 'Компани олдсонгүй';
const USER_NOT_FOUND = 'Хэрэглэгч олдсонгүй';
const NO_SUBSCRIPTION = 'Компанид захиалга байхгүй байна';
const ACTIVITY_CONCURRENCY = 8;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
/** LIKE-ийн тусгай тэмдэгтийг (% _ \) үгээр нь хайлтад тооцно */
const likePattern = (s: string): string => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Платформын админ: компани/захиалга/хэрэглэгчийн удирдлага. Бүх бичих үйлдэл нэг transaction + audit. */
@Injectable()
export class AdminService {
  constructor(
    private readonly dbs: DbService,
    private readonly audit: AuditService,
    private readonly subs: SubscriptionsService,
    private readonly receipts: BillingReceiptsService,
    private readonly clock: BillingClock,
  ) {}

  // ---------------------------------------------------------------- overview

  async overview(): Promise<AdminOverview> {
    const db = this.dbs.db;
    const now = this.clock.now();
    const since = new Date(now.getTime() - DAY30);
    const [[c], [u], statusRows, planRows, mrrRows, trials, [pay], [fresh]] = await Promise.all([
      db.select({ n: count() }).from(companies),
      db.select({ n: count() }).from(users),
      db.select({ status: subscriptions.status, n: count() }).from(subscriptions).groupBy(subscriptions.status),
      db
        .select({ code: plans.code, name: plans.name, n: count() })
        .from(subscriptions)
        .innerJoin(plans, eq(plans.id, subscriptions.planId))
        .where(inArray(subscriptions.status, PAID_STATUSES))
        .groupBy(plans.code, plans.name, plans.sortOrder)
        .orderBy(plans.sortOrder),
      db
        .select({ period: subscriptions.period, monthly: plans.monthlyPrice, yearly: plans.yearlyPrice })
        .from(subscriptions)
        .innerJoin(plans, eq(plans.id, subscriptions.planId))
        .where(inArray(subscriptions.status, PAID_STATUSES)),
      db
        .select({ id: companies.id, name: companies.name, trialEndsAt: subscriptions.trialEndsAt })
        .from(subscriptions)
        .innerJoin(companies, eq(companies.id, subscriptions.companyId))
        .where(
          and(
            eq(subscriptions.status, 'trialing'),
            gte(subscriptions.trialEndsAt, now),
            lte(subscriptions.trialEndsAt, addDays(now, 7)),
          ),
        )
        .orderBy(subscriptions.trialEndsAt),
      db
        .select({ n: count(), total: sql<string>`coalesce(sum(${billingPayments.amount}), 0)::text` })
        .from(billingPayments)
        .where(gte(sql`coalesce(${billingPayments.paidAt}, ${billingPayments.createdAt})`, since)),
      db.select({ n: count() }).from(companies).where(gte(companies.createdAt, since)),
    ]);

    const mrr = mrrRows.reduce(
      (acc, r) => acc.plus(r.period === 'yearly' ? new Decimal(r.yearly).div(12) : new Decimal(r.monthly)),
      new Decimal(0),
    );
    return {
      companies: c.n,
      users: u.n,
      byStatus: Object.fromEntries(statusRows.map((r) => [r.status, r.n])),
      byPlan: planRows.map((r) => ({ planCode: r.code, planName: r.name, count: r.n })),
      mrr: mrr.toFixed(2),
      trialsEndingSoon: trials.map((t) => ({ companyId: t.id, companyName: t.name, trialEndsAt: t.trialEndsAt!.toISOString() })),
      payments30d: { count: pay.n, amount: new Decimal(pay.total).toFixed(2) },
      newCompanies30d: fresh.n,
    };
  }

  // ---------------------------------------------------------------- companies

  async listCompanies(q: AdminCompanyQuery): Promise<Paged<AdminCompanyRow>> {
    const conds: (SQL | undefined)[] = [];
    if (q.search) {
      const p = likePattern(q.search);
      conds.push(
        or(
          sql`${companies.name} ilike ${p}`,
          sql`${companies.registrationNumber} ilike ${p}`,
          sql`exists (select 1 from platform.company_users cu join platform.users u on u.id = cu.user_id
                       where cu.company_id = ${companies.id} and u.email ilike ${p})`,
        ),
      );
    }
    if (q.status) conds.push(eq(subscriptions.status, q.status));
    if (q.planCode) conds.push(eq(plans.code, q.planCode));
    const where = and(...conds);

    const base = this.dbs.db
      .select({ n: count() })
      .from(companies)
      .leftJoin(subscriptions, eq(subscriptions.companyId, companies.id))
      .leftJoin(plans, eq(plans.id, subscriptions.planId))
      .where(where);
    const [{ n: total }] = await base;

    const rows = await this.rowQuery()
      .where(where)
      .orderBy(desc(companies.createdAt), companies.id)
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const activity = await this.activity30d(rows.map((r) => r.id));
    return { items: rows.map((r) => this.toRow(r, activity.get(r.id) ?? 0)), total, page: q.page, pageSize: q.pageSize };
  }

  async companyDetail(companyId: string): Promise<AdminCompanyDetail> {
    const [row] = await this.rowQuery().where(eq(companies.id, companyId)).limit(1);
    if (!row) throw new NotFoundException(COMPANY_NOT_FOUND);
    const db = this.dbs.db;
    const [activity, members, invoiceRows, actions] = await Promise.all([
      this.activity30d([companyId]),
      db
        .select({ userId: users.id, email: users.email, fullName: users.fullName, role: companyUsers.role })
        .from(companyUsers)
        .innerJoin(users, eq(users.id, companyUsers.userId))
        .where(eq(companyUsers.companyId, companyId))
        .orderBy(companyUsers.createdAt),
      db
        .select({ inv: billingInvoices, planCode: plans.code })
        .from(billingInvoices)
        .innerJoin(plans, eq(plans.id, billingInvoices.planId))
        .where(eq(billingInvoices.companyId, companyId))
        .orderBy(desc(billingInvoices.createdAt), desc(billingInvoices.number))
        .limit(100),
      db
        .select({ at: auditLog.createdAt, action: auditLog.action, byEmail: users.email, meta: auditLog.meta })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.userId))
        .where(and(eq(auditLog.companyId, companyId), sql`${auditLog.action} like 'admin.%'`))
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
        .limit(20),
    ]);
    const pays = invoiceRows.length
      ? await db
          .select({ invoiceId: billingPayments.invoiceId, provider: billingPayments.provider, ref: billingPayments.providerPaymentId })
          .from(billingPayments)
          .where(inArray(billingPayments.invoiceId, invoiceRows.map((r) => r.inv.id)))
          .orderBy(billingPayments.createdAt)
      : [];
    const payByInvoice = new Map<string, (typeof pays)[number]>();
    for (const p of pays) if (!payByInvoice.has(p.invoiceId)) payByInvoice.set(p.invoiceId, p);

    return {
      ...this.toRow(row, activity.get(companyId) ?? 0),
      period: row.period,
      graceEndsAt: iso(row.graceEndsAt),
      members,
      invoices: invoiceRows.map(({ inv, planCode }) => ({
        id: inv.id,
        number: inv.number,
        planCode,
        period: inv.period,
        amount: inv.amount,
        status: inv.status,
        paidAt: iso(inv.paidAt),
        provider: payByInvoice.get(inv.id)?.provider ?? null,
        reference: payByInvoice.get(inv.id)?.ref ?? null,
      })),
      adminActions: actions.map((a) => ({ at: a.at.toISOString(), action: a.action, byEmail: a.byEmail, meta: a.meta })),
    };
  }

  /** Захиалгыг +days сунгана (төлөв active болно; trialing бол туршилт сунгана). */
  async extend(companyId: string, input: AdminExtendInput, adminId: string): Promise<AdminCompanyDetail> {
    const now = this.clock.now();
    const meta = await this.dbs.db.transaction(async (tx) => {
      const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.companyId, companyId)).for('update').limit(1);
      if (!sub) throw new NotFoundException(NO_SUBSCRIPTION);
      if (sub.status === 'cancelled') throw new BadRequestException('Цуцлагдсан захиалгыг сунгах боломжгүй');
      const prevEnd = sub.currentPeriodEnd;
      let set: Partial<typeof subscriptions.$inferInsert>;
      if (sub.status === 'trialing') {
        const base = maxDate(now, sub.trialEndsAt ?? sub.currentPeriodEnd ?? now);
        const end = addDays(base, input.days);
        set = { trialEndsAt: end, currentPeriodEnd: end, updatedAt: now };
      } else {
        const end = addDays(maxDate(now, sub.currentPeriodEnd ?? now), input.days);
        set = {
          status: 'active',
          currentPeriodEnd: end,
          currentPeriodStart: sub.status === 'active' ? sub.currentPeriodStart : now,
          graceEndsAt: null,
          updatedAt: now,
        };
      }
      await tx.update(subscriptions).set(set).where(eq(subscriptions.id, sub.id));
      return { days: input.days, reason: input.reason, fromStatus: sub.status, from: iso(prevEnd), to: iso(set.currentPeriodEnd as Date) };
    });
    await this.audit.record({ action: AuditAction.adminExtend, companyId, userId: adminId, entityId: companyId, meta });
    return this.companyDetail(companyId);
  }

  /** Багц солих (хугацаа, төлөв хэвээр) */
  async changePlan(companyId: string, input: AdminChangePlanInput, adminId: string): Promise<AdminCompanyDetail> {
    const meta = await this.dbs.db.transaction(async (tx) => {
      const [plan] = await tx.select().from(plans).where(eq(plans.code, input.planCode)).limit(1);
      if (!plan || !plan.isActive) throw new NotFoundException(PLAN_NOT_FOUND);
      const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.companyId, companyId)).for('update').limit(1);
      if (!sub) throw new NotFoundException(NO_SUBSCRIPTION);
      const [prev] = await tx.select({ code: plans.code }).from(plans).where(eq(plans.id, sub.planId)).limit(1);
      await tx.update(subscriptions).set({ planId: plan.id, updatedAt: this.clock.now() }).where(eq(subscriptions.id, sub.id));
      return { from: prev?.code ?? null, to: plan.code, reason: input.reason };
    });
    await this.audit.record({ action: AuditAction.adminChangePlan, companyId, userId: adminId, entityId: companyId, meta });
    return this.companyDetail(companyId);
  }

  /**
   * Банкны шилжүүлэг: paid нэхэмжлэх + payment('manual') + applyPayment (QPay-тэй ижил) + e-barimt outbox —
   * нэг transaction. reference давхардвал 409 (бүх зүйл буцна).
   */
  async manualPayment(companyId: string, input: AdminManualPaymentInput, adminId: string): Promise<AdminCompanyDetail> {
    const now = this.clock.now();
    const paidAt = new Date(`${input.paidAt}T12:00:00+08:00`);
    if (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
      throw new BadRequestException('Төлсөн огноо буруу байна');
    }
    const result = await this.dbs.db.transaction(async (tx) => {
      const [company] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId)).limit(1);
      if (!company) throw new NotFoundException(COMPANY_NOT_FOUND);
      const [plan] = await tx.select().from(plans).where(eq(plans.code, input.planCode)).limit(1);
      if (!plan || !plan.isActive) throw new NotFoundException(PLAN_NOT_FOUND);

      const seq = await nextInvoiceSeq(tx, ubYear(now));
      const [inv] = await tx
        .insert(billingInvoices)
        .values({
          number: formatInvoiceNumber(ubYear(now), seq),
          companyId,
          planId: plan.id,
          period: input.period,
          amount: new Decimal(input.amount).toFixed(2),
          status: 'paid',
          paidAt,
          createdByUserId: adminId,
        })
        .returning();
      const inserted = await tx
        .insert(billingPayments)
        .values({
          invoiceId: inv.id,
          companyId,
          provider: MANUAL_PROVIDER,
          providerPaymentId: input.reference,
          amount: inv.amount,
          currency: 'MNT',
          paidAt,
          rawPayload: { source: 'admin', adminId, note: input.note },
        })
        .onConflictDoNothing({ target: [billingPayments.provider, billingPayments.providerPaymentId] })
        .returning({ id: billingPayments.id });
      if (!inserted.length) throw new ConflictException('Энэ гүйлгээний дугаартай төлбөр бүртгэгдсэн байна');

      const { currentPeriodEnd } = await this.subs.applyPayment(tx, { companyId, planId: plan.id, period: input.period }, now);
      await this.receipts.enqueue(tx, inv);
      return { invoiceId: inv.id, number: inv.number, currentPeriodEnd };
    });
    await this.audit.record({
      action: AuditAction.adminManualPayment,
      companyId,
      userId: adminId,
      entityId: result.invoiceId,
      meta: {
        planCode: input.planCode,
        period: input.period as BillingPeriod,
        amount: new Decimal(input.amount).toFixed(2),
        reference: input.reference,
        note: input.note,
        invoice: result.number,
        periodEnd: result.currentPeriodEnd.toISOString(),
      },
    });
    // Commit-ийн дараа баримтыг шууд гаргахыг оролдоно (QPay settle-тэй адил; алдаа шидэхгүй, retry: lifecycle job)
    void this.receipts.issueForInvoice(result.invoiceId);
    return this.companyDetail(companyId);
  }

  // ---------------------------------------------------------------- users

  async listUsers(q: AdminUserQuery): Promise<Paged<AdminUserRow>> {
    const p = q.search ? likePattern(q.search) : null;
    const where = p ? or(sql`${users.email} ilike ${p}`, sql`${users.fullName} ilike ${p}`) : undefined;
    const [{ n: total }] = await this.dbs.db.select({ n: count() }).from(users).where(where);
    const rows = await this.userQuery()
      .where(where)
      .orderBy(desc(users.createdAt), users.id)
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return { items: rows.map(toUserRow), total, page: q.page, pageSize: q.pageSize };
  }

  async deactivateUser(userId: string, adminId: string): Promise<AdminUserRow> {
    if (userId === adminId) throw new BadRequestException('Өөрийгөө идэвхгүй болгох боломжгүй');
    const target = await this.dbs.db.transaction(async (tx) => {
      const [t] = await tx.update(users).set({ isActive: false }).where(eq(users.id, userId)).returning({ email: users.email });
      if (!t) throw new NotFoundException(USER_NOT_FOUND);
      await tx
        .update(refreshTokens)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(refreshTokens.userId, userId), sql`${refreshTokens.revokedAt} is null`));
      return t;
    });
    await this.audit.record({ action: AuditAction.adminUserDeactivate, userId: adminId, entityId: userId, meta: { email: target.email } });
    return this.userRow(userId);
  }

  async activateUser(userId: string, adminId: string): Promise<AdminUserRow> {
    const [t] = await this.dbs.db.update(users).set({ isActive: true }).where(eq(users.id, userId)).returning({ email: users.email });
    if (!t) throw new NotFoundException(USER_NOT_FOUND);
    await this.audit.record({ action: AuditAction.adminUserActivate, userId: adminId, entityId: userId, meta: { email: t.email } });
    return this.userRow(userId);
  }

  /** 2FA-г цуцалж, сэргээх кодыг устгана (refresh token хэвээр — хэрэглэгч аппаа алдсан ч нууц үгээр нэвтэрнэ) */
  async resetMfa(userId: string, adminId: string): Promise<AdminUserRow> {
    const target = await this.dbs.db.transaction(async (tx) => {
      const [t] = await tx
        .update(users)
        .set({ totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null, mfaFailedCount: 0, mfaLockedUntil: null })
        .where(eq(users.id, userId))
        .returning({ email: users.email });
      if (!t) throw new NotFoundException(USER_NOT_FOUND);
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
      return t;
    });
    await this.audit.record({ action: AuditAction.adminUserResetMfa, userId: adminId, entityId: userId, meta: { email: target.email } });
    return this.userRow(userId);
  }

  // ---------------------------------------------------------------- helpers

  private async userRow(userId: string): Promise<AdminUserRow> {
    const [r] = await this.userQuery().where(eq(users.id, userId)).limit(1);
    if (!r) throw new NotFoundException(USER_NOT_FOUND);
    return toUserRow(r);
  }

  private userQuery() {
    return this.dbs.db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
        isPlatformAdmin: users.isPlatformAdmin,
        totp: users.totpEnabledAt,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
        companyCount: sql<number>`(select count(*)::int from platform.company_users cu where cu.user_id = ${users.id})`,
      })
      .from(users);
  }

  private rowQuery() {
    return this.dbs.db
      .select({
        id: companies.id,
        name: companies.name,
        registrationNumber: companies.registrationNumber,
        createdAt: companies.createdAt,
        ownerEmail: sql<string | null>`(select u.email from platform.company_users cu join platform.users u on u.id = cu.user_id
                                         where cu.company_id = ${companies.id} and cu.role = 'owner'
                                         order by cu.created_at limit 1)`,
        memberCount: sql<number>`(select count(*)::int from platform.company_users cu where cu.company_id = ${companies.id})`,
        planCode: plans.code,
        planName: plans.name,
        status: subscriptions.status,
        period: subscriptions.period,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        trialEndsAt: subscriptions.trialEndsAt,
        graceEndsAt: subscriptions.graceEndsAt,
      })
      .from(companies)
      .leftJoin(subscriptions, eq(subscriptions.companyId, companies.id))
      .leftJoin(plans, eq(plans.id, subscriptions.planId));
  }

  private toRow(r: CompanyRowRaw, activity30d: number): AdminCompanyRow {
    return {
      id: r.id,
      name: r.name,
      registrationNumber: r.registrationNumber,
      createdAt: r.createdAt.toISOString(),
      ownerEmail: r.ownerEmail,
      memberCount: Number(r.memberCount),
      planCode: r.planCode,
      planName: r.planName,
      status: r.status,
      endsAt: iso(r.status === 'trialing' ? r.trialEndsAt : r.currentPeriodEnd),
      activity30d,
    };
  }

  /**
   * Сүүлийн 30 хоногийн журналын бичилтийн тоо. ledger хүснэгт RLS-тэй (FORCE) тул cross-tenant нэг query
   * хийх боломжгүй — зөвхөн хуудасны компаниудыг withTenant-аар (RLS-ийг тойрохгүйгээр) дараалан/багцаар тоолно.
   */
  private async activity30d(companyIds: string[]): Promise<Map<string, number>> {
    const since = new Date(this.clock.now().getTime() - DAY30);
    const out = new Map<string, number>();
    for (let i = 0; i < companyIds.length; i += ACTIVITY_CONCURRENCY) {
      await Promise.all(
        companyIds.slice(i, i + ACTIVITY_CONCURRENCY).map(async (id) => {
          const [r] = await this.dbs.withTenant(id, (tx) =>
            tx
              .select({ n: count() })
              .from(journalEntries)
              .where(and(eq(journalEntries.companyId, id), gte(journalEntries.createdAt, since))),
          );
          out.set(id, r?.n ?? 0);
        }),
      );
    }
    return out;
  }
}

const MANUAL_PROVIDER = 'manual';
const maxDate = (a: Date, b: Date): Date => (a.getTime() >= b.getTime() ? a : b);

function toUserRow(r: {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  totp: Date | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  companyCount: number;
}): AdminUserRow {
  return {
    id: r.id,
    email: r.email,
    fullName: r.fullName,
    isActive: r.isActive,
    isPlatformAdmin: r.isPlatformAdmin,
    mfaEnabled: r.totp != null,
    companyCount: Number(r.companyCount),
    createdAt: r.createdAt.toISOString(),
    lastLoginAt: iso(r.lastLoginAt),
  };
}

type CompanyRowRaw = Awaited<ReturnType<AdminService['rowQuery']>>[number];
