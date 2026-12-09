import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  type BillingInvoice,
  type BillingInvoiceDetail,
  BillingPeriodLabel,
  type CheckoutInput,
  type QpayCallbackResponse,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { billingInvoices, billingInvoiceSequences, billingPayments, plans } from '../../db/schema';
import { isUuid } from '../../platform/uuid';
import { BillingClock } from './billing-clock';
import { BillingReceiptsService } from './billing-receipts.service';
import {
  INVOICE_NOT_FOUND,
  type InvoiceRow,
  PLAN_NOT_FOUND,
  toInvoiceDetailDto,
  toInvoiceDto,
} from './billing.common';
import {
  callbackSecret,
  DEFAULT_POLL_MIN_INTERVAL_MS,
  INVOICE_TTL_MS,
  publicApiUrl,
  qpayReceiverCode,
} from './billing.config';
import { signCallbackToken, verifyCallbackToken } from './domain/callback-token';
import { formatInvoiceNumber, ubYear } from './domain/period';
import { PlansService } from './plans.service';
import { QpayClient, QpayError, type QpayInvoiceResult, QPAY_MESSAGES } from './qpay/qpay.client';
import { SubscriptionsService } from './subscriptions.service';

export const QPAY_PROVIDER = 'qpay';
export const CALLBACK_PATH = '/api/billing/qpay/callback';
/** Дахин ашиглах pending нэхэмжлэхэд дор хаяж ийм хугацаа үлдсэн байх */
const REUSE_MIN_REMAINING_MS = 60 * 60 * 1000;
const INVOICE_LIST_LIMIT = 100;

/** Нэхэмжлэх (checkout), QPay-ээр төлбөр баталгаажуулах (callback/poll), түүх. */
@Injectable()
export class BillingInvoicesService {
  private readonly logger = new Logger(BillingInvoicesService.name);
  /** invoiceId → сүүлд QPay-ээс шалгасан цаг (ms) — polling-оос QPay-г хамгаална */
  private readonly lastChecked = new Map<string, number>();
  /** Тестэд 0 болгож болно */
  pollMinIntervalMs = DEFAULT_POLL_MIN_INTERVAL_MS;

  constructor(
    private readonly dbs: DbService,
    private readonly plans: PlansService,
    private readonly subscriptions: SubscriptionsService,
    private readonly qpay: QpayClient,
    private readonly clock: BillingClock,
    private readonly receipts: BillingReceiptsService,
  ) {}

  // ---------------------------------------------------------------- checkout

  async checkout(companyId: string, userId: string, input: CheckoutInput): Promise<BillingInvoiceDetail> {
    const baseUrl = publicApiUrl();
    const secret = callbackSecret();
    if (!baseUrl || !secret) {
      this.logger.error('Checkout unavailable: PUBLIC_API_URL or BILLING_CALLBACK_SECRET (16+ chars) is not set');
      throw new ServiceUnavailableException(QPAY_MESSAGES.not_configured);
    }
    const plan = await this.plans.findByCode(input.planCode);
    if (!plan || !plan.isActive) throw new NotFoundException(PLAN_NOT_FOUND);
    const amount = input.period === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
    if (!new Decimal(amount).gt(0)) throw new BadRequestException('Энэ багцыг төлбөрөөр сунгах боломжгүй');
    const now = this.clock.now();

    // Давхар товшилт / дахин нээхэд шинэ нэхэмжлэх үүсгэхгүй
    const [reusable] = await this.dbs.db
      .select()
      .from(billingInvoices)
      .where(
        and(
          eq(billingInvoices.companyId, companyId),
          eq(billingInvoices.planId, plan.id),
          eq(billingInvoices.period, input.period),
          eq(billingInvoices.status, 'pending'),
          eq(billingInvoices.amount, amount),
          isNotNull(billingInvoices.qpayInvoiceId),
          gt(billingInvoices.expiresAt, new Date(now.getTime() + REUSE_MIN_REMAINING_MS)),
        ),
      )
      .orderBy(desc(billingInvoices.createdAt))
      .limit(1);
    if (reusable) return toInvoiceDetailDto(reusable, plan);

    const invoice = await this.dbs.db.transaction(async (tx) => {
      const year = ubYear(now);
      const seq = await nextInvoiceSeq(tx, year);
      const [row] = await tx
        .insert(billingInvoices)
        .values({
          number: formatInvoiceNumber(year, seq),
          companyId,
          planId: plan.id,
          period: input.period,
          amount,
          status: 'pending',
          createdByUserId: userId,
          expiresAt: new Date(now.getTime() + INVOICE_TTL_MS),
        })
        .returning();
      return row;
    });

    let qpay: QpayInvoiceResult;
    try {
      qpay = await this.qpay.createInvoice({
        senderInvoiceNo: invoice.id,
        receiverCode: qpayReceiverCode(),
        description: `Санхүү SaaS: ${plan.name} багц (${BillingPeriodLabel[input.period].toLowerCase()}), ${invoice.number}`,
        amount,
        callbackUrl: `${baseUrl}${CALLBACK_PATH}?invoice=${invoice.id}&token=${signCallbackToken(secret, invoice.id)}`,
      });
    } catch (err) {
      await this.dbs.db
        .update(billingInvoices)
        .set({ status: 'cancelled', updatedAt: now })
        .where(eq(billingInvoices.id, invoice.id));
      throw this.toHttpError(err, `create QPay invoice for ${invoice.number}`);
    }

    const [updated] = await this.dbs.db
      .update(billingInvoices)
      .set({
        qpayInvoiceId: qpay.invoiceId,
        qrText: qpay.qrText,
        qrImage: qpay.qrImage,
        paymentUrl: qpay.paymentUrl,
        deeplinks: qpay.deeplinks,
        updatedAt: now,
      })
      .where(eq(billingInvoices.id, invoice.id))
      .returning();
    this.logger.log(`Invoice ${invoice.number} created for company ${companyId} (${plan.code}/${input.period})`);
    return toInvoiceDetailDto(updated, plan);
  }

  // ---------------------------------------------------------------- queries

  async list(companyId: string): Promise<BillingInvoice[]> {
    const rows = await this.dbs.db
      .select({ inv: billingInvoices, planCode: plans.code, planName: plans.name })
      .from(billingInvoices)
      .innerJoin(plans, eq(plans.id, billingInvoices.planId))
      .where(eq(billingInvoices.companyId, companyId))
      .orderBy(desc(billingInvoices.createdAt), desc(billingInvoices.number))
      .limit(INVOICE_LIST_LIMIT);
    const receipts = await this.receipts.findByInvoiceIds(rows.map((r) => r.inv.id));
    return rows.map((r) => toInvoiceDto(r.inv, { code: r.planCode, name: r.planName }, receipts.get(r.inv.id)));
  }

  /** pending бол QPay-ээс дахин шалгана (QPay алдаа → одоогийн төлөвөөр, 5xx биш) */
  async status(companyId: string, invoiceId: string): Promise<BillingInvoiceDetail> {
    let found = await this.findWithPlan(companyId, invoiceId);
    if (!found) throw new NotFoundException(INVOICE_NOT_FOUND);
    if (found.inv.status === 'pending' && found.inv.qpayInvoiceId && this.pollAllowed(invoiceId)) {
      try {
        await this.settle(invoiceId);
      } catch (err) {
        this.logger.warn(`Status re-check for invoice ${found.inv.number} failed: ${(err as Error)?.message ?? err}`);
      }
      found = (await this.findWithPlan(companyId, invoiceId)) ?? found;
    }
    const receipt = (await this.receipts.findByInvoiceIds([invoiceId])).get(invoiceId);
    return toInvoiceDetailDto(found.inv, found.plan, receipt);
  }

  // ---------------------------------------------------------------- QPay callback / settlement

  /** Нийтийн callback: token (HMAC) шалгаад QPay `payment/check`-ээр баталгаажуулна. Body-г огт уншихгүй. */
  async handleCallback(invoiceId: unknown, token: unknown): Promise<QpayCallbackResponse> {
    const secret = callbackSecret();
    if (!secret || !verifyCallbackToken(secret, invoiceId, token)) {
      throw new ForbiddenException('Callback-ийн баталгаажуулах token буруу байна');
    }
    if (!isUuid(invoiceId)) throw new BadRequestException('Нэхэмжлэхийн дугаар буруу байна');
    try {
      const inv = await this.settle(invoiceId.toLowerCase());
      return { invoiceId: inv.id, status: inv.status };
    } catch (err) {
      throw this.toHttpError(err, `QPay callback for invoice ${invoiceId}`);
    }
  }

  /**
   * QPay `payment/check`-ээр шалгаж, PAID мөрүүдийн нийлбэр нэхэмжлэхийн дүнд хүрсэн бол: төлбөрүүдийг бүртгэж
   * (provider_payment_id давтагдашгүй), нэхэмжлэх paid, захиалгыг сунгана — нэг transaction-д, нэхэмжлэхийн мөрийг
   * түгжиж. Idempotent: аль хэдийн paid бол өөрчлөхгүй. expired нэхэмжлэхэд хожуу орсон төлбөрийг ч хүлээн авна.
   */
  async settle(invoiceId: string): Promise<InvoiceRow> {
    const [inv] = await this.dbs.db.select().from(billingInvoices).where(eq(billingInvoices.id, invoiceId)).limit(1);
    if (!inv) throw new NotFoundException(INVOICE_NOT_FOUND);
    if (inv.status === 'paid' || inv.status === 'cancelled' || !inv.qpayInvoiceId) return inv;

    if (this.lastChecked.size > 10_000) this.lastChecked.clear();
    this.lastChecked.set(invoiceId, Date.now());
    const check = await this.qpay.checkPayment(inv.qpayInvoiceId);
    const byId = new Map(
      check.rows.filter((r) => r.status === 'PAID' && r.currency === 'MNT').map((r) => [r.paymentId, r] as const),
    );
    const paidRows = [...byId.values()];
    if (!paidRows.length) return inv;

    const result = await this.dbs.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(billingInvoices).where(eq(billingInvoices.id, invoiceId)).for('update');
      if (locked.status === 'paid') return locked;

      await tx
        .insert(billingPayments)
        .values(
          paidRows.map((r) => ({
            invoiceId,
            companyId: locked.companyId,
            provider: QPAY_PROVIDER,
            providerPaymentId: r.paymentId,
            amount: r.amount,
            currency: r.currency,
            paidAt: parseDate(r.paidAt),
            rawPayload: r.raw ?? {},
          })),
        )
        .onConflictDoNothing({ target: [billingPayments.provider, billingPayments.providerPaymentId] });

      const total = paidRows.reduce((acc, r) => acc.plus(r.amount), new Decimal(0));
      if (total.lt(locked.amount)) {
        this.logger.warn(`Invoice ${locked.number}: paid ${total.toFixed(2)} < amount ${locked.amount}; stays pending`);
        return locked;
      }

      const now = this.clock.now();
      const [paid] = await tx
        .update(billingInvoices)
        .set({ status: 'paid', paidAt: now, updatedAt: now })
        .where(eq(billingInvoices.id, invoiceId))
        .returning();
      const { currentPeriodEnd } = await this.subscriptions.applyPayment(
        tx,
        { companyId: locked.companyId, planId: locked.planId, period: locked.period },
        now,
      );
      this.logger.log(
        `Invoice ${locked.number} paid; company ${locked.companyId} active until ${currentPeriodEnd.toISOString()}`,
      );
      await this.receipts.enqueue(tx, paid);
      this.lastChecked.delete(invoiceId);
      return paid;
    });
    // Commit-ийн дараа баримтыг шууд гаргахыг оролдоно — callback-ийг блоклохгүй, алдаа шидэхгүй (retry: lifecycle job)
    if (result.status === 'paid') void this.receipts.issueForInvoice(invoiceId);
    return result;
  }

  // ---------------------------------------------------------------- helpers

  private async findWithPlan(companyId: string, invoiceId: string) {
    const [row] = await this.dbs.db
      .select({ inv: billingInvoices, planCode: plans.code, planName: plans.name })
      .from(billingInvoices)
      .innerJoin(plans, eq(plans.id, billingInvoices.planId))
      .where(and(eq(billingInvoices.id, invoiceId), eq(billingInvoices.companyId, companyId)))
      .limit(1);
    return row ? { inv: row.inv, plan: { code: row.planCode, name: row.planName } } : null;
  }

  private pollAllowed(invoiceId: string): boolean {
    const last = this.lastChecked.get(invoiceId);
    return last === undefined || Date.now() - last >= this.pollMinIntervalMs;
  }

  private toHttpError(err: unknown, context: string): HttpException {
    if (err instanceof HttpException) return err;
    if (err instanceof QpayError) {
      this.logger.warn(`${context}: ${err.kind}`);
      return err.kind === 'not_configured'
        ? new ServiceUnavailableException(err.message)
        : new BadGatewayException(err.message);
    }
    this.logger.error(`${context} failed`, err instanceof Error ? err.stack : String(err));
    return new BadGatewayException(QPAY_MESSAGES.network);
  }
}

/** Жил бүрийн тоолуур: ТН-{он}-{000001}. Нэхэмжлэх оруулах transaction дотор (мөрийн түгжээтэй upsert). */
export async function nextInvoiceSeq(tx: Tx, year: number): Promise<number> {
  const [row] = await tx
    .insert(billingInvoiceSequences)
    .values({ year, lastNumber: 1 })
    .onConflictDoUpdate({
      target: billingInvoiceSequences.year,
      set: { lastNumber: sql`${billingInvoiceSequences.lastNumber} + 1` },
    })
    .returning({ lastNumber: billingInvoiceSequences.lastNumber });
  return row.lastNumber;
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
