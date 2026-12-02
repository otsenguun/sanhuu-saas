import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { billingInvoices, billingReceipts, companies, plans } from '../../db/schema';
import { buildReceiptPayload, newBillIdSuffix, selectReceiptType } from '../ebarimt/domain/receipt-builder';
import { PosApiClient, PosApiError, TinLookupClient } from '../ebarimt/posapi/posapi.client';
import type { InvoiceRow, ReceiptRow } from './billing.common';
import { platformEbarimtConfig } from './billing.config';
import { MAX_RECEIPT_ATTEMPTS, RECEIPT_LEASE_MS, buildSubscriptionLine, receiptBackoffMs } from './domain/receipt-plan';

export const RECEIPT_BATCH_LIMIT = 20;
const MISCONFIGURED_MESSAGE = 'Баримт гаргах тохиргоо дутуу байна — системийн администраторт мэдэгдэнэ үү';
const UNEXPECTED_MESSAGE = 'Баримт гаргах үед системийн алдаа гарлаа';
/** ТАМААГЛАЛ (баталгаажуулах): QPay нь бэлэн бус төлбөр тул PAYMENT_CARD */
const PAYMENT_CODE = 'PAYMENT_CARD' as const;

/** Захиалгын төлбөрийн e-barimt (outbox): мөр үүсгэх, атомаар claim хийж PosAPI руу илгээх, retry. */
@Injectable()
export class BillingReceiptsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BillingReceiptsService.name);

  constructor(
    private readonly dbs: DbService,
    private readonly pos: PosApiClient,
    private readonly tins: TinLookupClient,
  ) {}

  onApplicationBootstrap(): void {
    const cfg = platformEbarimtConfig();
    if (cfg?.missing.length) {
      const msg = `Operator e-barimt is misconfigured: missing ${cfg.missing.join(', ')} — receipts will FAIL`;
      if (process.env.NODE_ENV === 'production') this.logger.error(`!!! ${msg}`);
      else this.logger.warn(msg);
    }
  }

  /** Нэхэмжлэх paid болсон transaction-д дуудна. Давхар дуудлага аюулгүй (invoice_id unique). */
  async enqueue(tx: Tx, inv: Pick<InvoiceRow, 'id' | 'companyId'>): Promise<void> {
    await tx
      .insert(billingReceipts)
      .values({
        invoiceId: inv.id,
        companyId: inv.companyId,
        status: platformEbarimtConfig() ? 'pending' : 'disabled',
        billIdSuffix: newBillIdSuffix(),
      })
      .onConflictDoNothing({ target: billingReceipts.invoiceId });
  }

  /** Settle commit хийсний дараа: callback-ийг хэзээ ч блоклохгүй, шидэхгүй */
  async issueForInvoice(invoiceId: string): Promise<void> {
    try {
      const [r] = await this.dbs.db
        .select({ id: billingReceipts.id })
        .from(billingReceipts)
        .where(eq(billingReceipts.invoiceId, invoiceId))
        .limit(1);
      if (r) await this.attempt(r.id);
    } catch (err) {
      this.logger.error(`Receipt issue for invoice ${invoiceId} failed`, err instanceof Error ? err.stack : String(err));
    }
  }

  /** Хугацаа нь болсон pending баримтуудыг боловсруулна. Буцаах утга: claim хийж оролдсон тоо. */
  async processDue(limit = RECEIPT_BATCH_LIMIT): Promise<number> {
    const due = await this.dbs.db
      .select({ id: billingReceipts.id })
      .from(billingReceipts)
      .where(and(eq(billingReceipts.status, 'pending'), lte(billingReceipts.nextAttemptAt, sql`now()`)))
      .orderBy(asc(billingReceipts.nextAttemptAt))
      .limit(limit);
    let n = 0;
    for (const { id } of due) {
      try {
        if (await this.attempt(id)) n++;
      } catch (err) {
        this.logger.error(`Receipt ${id} attempt crashed`, err instanceof Error ? err.stack : String(err));
      }
    }
    return n;
  }

  /** Атомаар claim хийсэн нэг л дуудлага PosAPI руу явна. true = claim хийсэн. */
  async attempt(receiptId: string): Promise<boolean> {
    const [claimed] = await this.dbs.db
      .update(billingReceipts)
      .set({
        attempts: sql`${billingReceipts.attempts} + 1`,
        nextAttemptAt: sql`now() + ${RECEIPT_LEASE_MS} * interval '1 millisecond'`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(billingReceipts.id, receiptId),
          eq(billingReceipts.status, 'pending'),
          lte(billingReceipts.nextAttemptAt, sql`now()`),
        ),
      )
      .returning();
    if (!claimed) return false;

    try {
      await this.send(claimed);
    } catch (err) {
      const known = err instanceof PosApiError;
      if (!known) this.logger.error(`Receipt ${receiptId} unexpected error`, err instanceof Error ? err.stack : String(err));
      await this.fail(claimed, known ? err.message : UNEXPECTED_MESSAGE, known ? err.retriable : true);
    }
    return true;
  }

  private async send(r: ReceiptRow): Promise<void> {
    const cfg = platformEbarimtConfig();
    if (!cfg) {
      // Feature дараа нь унтраагдсан: илгээхгүй
      await this.setStatus(r.id, { status: 'disabled', lastError: null });
      return;
    }
    if (cfg.missing.length) {
      this.logger.error(`Operator e-barimt misconfigured: missing ${cfg.missing.join(', ')}`);
      throw new PosApiError(MISCONFIGURED_MESSAGE, false);
    }
    const [row] = await this.dbs.db
      .select({ inv: billingInvoices, planName: plans.name, regNo: companies.registrationNumber, vat: companies.isVatPayer })
      .from(billingInvoices)
      .innerJoin(plans, eq(plans.id, billingInvoices.planId))
      .innerJoin(companies, eq(companies.id, billingInvoices.companyId))
      .where(eq(billingInvoices.id, r.invoiceId))
      .limit(1);
    if (!row) throw new PosApiError('Нэхэмжлэх олдсонгүй', false);

    const tin = await this.tins.resolve(row.regNo);
    const type = selectReceiptType({ partnerType: 'organization', partnerIsVatPayer: row.vat, tin });
    const payload = buildReceiptPayload({
      merchantTin: cfg.merchantTin!,
      districtCode: cfg.districtCode!,
      branchNo: cfg.branchNo,
      posNo: cfg.posNo,
      classificationCode: cfg.classificationCode!,
      measureUnit: cfg.measureUnit,
      lines: [
        buildSubscriptionLine({
          planName: row.planName,
          period: row.inv.period,
          amount: row.inv.amount,
          vatPayer: cfg.vatPayer,
        }),
      ],
      type,
      customerTin: tin,
      paymentCode: PAYMENT_CODE,
      billIdSuffix: r.billIdSuffix,
    });
    const res = await this.pos.createReceipt({ baseUrl: cfg.baseUrl, trusted: true }, payload);
    await this.setStatus(r.id, {
      status: 'issued',
      type,
      customerTin: type === 'B2B_RECEIPT' ? tin : null,
      receiptId: res.id,
      lottery: res.lottery ?? null,
      qrData: res.qrData ?? null,
      receiptDate: res.date,
      issuedAt: new Date(),
      lastError: null,
    });
    this.logger.log(`Billing receipt issued for invoice ${row.inv.number} (${type})`);
  }

  private async fail(r: ReceiptRow, message: string, retriable: boolean): Promise<void> {
    if (!retriable || r.attempts >= MAX_RECEIPT_ATTEMPTS) {
      await this.setStatus(r.id, { status: 'failed', lastError: message });
      this.logger.warn(`Billing receipt ${r.id} failed permanently after ${r.attempts} attempt(s)`);
      return;
    }
    await this.dbs.db
      .update(billingReceipts)
      .set({
        lastError: message,
        nextAttemptAt: sql`now() + ${receiptBackoffMs(r.attempts)} * interval '1 millisecond'`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(billingReceipts.id, r.id), eq(billingReceipts.status, 'pending')));
  }

  private async setStatus(id: string, set: Partial<typeof billingReceipts.$inferInsert>): Promise<void> {
    await this.dbs.db
      .update(billingReceipts)
      .set({ ...set, updatedAt: new Date() })
      .where(and(eq(billingReceipts.id, id), eq(billingReceipts.status, 'pending')));
  }

  /** invoiceId → баримт */
  async findByInvoiceIds(ids: string[]): Promise<Map<string, ReceiptRow>> {
    if (!ids.length) return new Map();
    const rows = await this.dbs.db.select().from(billingReceipts).where(inArray(billingReceipts.invoiceId, ids));
    return new Map(rows.map((r) => [r.invoiceId, r]));
  }
}
