import { BadGatewayException, BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { EbarimtSendDataResult, EbarimtStatus, IssueReceiptInput, Paginated, Receipt, ReceiptQuery } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, count, desc, eq, ilike, or, type SQL, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { invoiceLines, invoices, partners, receipts } from '../../../db/schema';
import { buildReceiptPayload, newBillIdSuffix, selectReceiptType } from '../domain/receipt-builder';
import { SALES_INVOICE_CANCELLED, SALES_INVOICE_POSTED, type SalesInvoiceEvent } from '../ebarimt.constants';
import { type PosApiConfig, PosApiClient, PosApiError, type PosReceiptPayload, TinLookupClient } from '../posapi/posapi.client';
import { EbarimtSettingsService, type SettingsRow } from '../settings/ebarimt-settings.service';

type ReceiptRow = typeof receipts.$inferSelect;

const NOT_FOUND = 'Баримт олдсонгүй';
const ACTIVE_CONFLICT = 'Энэ нэхэмжлэхэд идэвхтэй e-barimt баримт аль хэдийн үүссэн байна (амжилтгүй бол дахин оролдоно уу)';

function cfgOf(s: Pick<SettingsRow, 'posApiBaseUrl'>): PosApiConfig {
  return { baseUrl: s.posApiBaseUrl };
}

@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(
    private readonly dbs: DbService,
    private readonly settings: EbarimtSettingsService,
    private readonly pos: PosApiClient,
    private readonly tins: TinLookupClient,
  ) {}

  // ---------------------------------------------------------------- queries

  async list(companyId: string, q: ReceiptQuery): Promise<Paginated<Receipt>> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const conds: SQL[] = [eq(receipts.companyId, companyId)];
      if (q.status) conds.push(eq(receipts.status, q.status));
      if (q.type) conds.push(eq(receipts.type, q.type));
      if (q.sourceId) conds.push(eq(receipts.sourceId, q.sourceId));
      if (q.from) conds.push(sql`(${receipts.createdAt} at time zone 'Asia/Ulaanbaatar')::date >= ${q.from}::date`);
      if (q.to) conds.push(sql`(${receipts.createdAt} at time zone 'Asia/Ulaanbaatar')::date <= ${q.to}::date`);
      if (q.search) {
        const p = `%${q.search.replace(/[%_\\]/g, '\\$&')}%`;
        conds.push(or(ilike(receipts.ddtd, p), ilike(receipts.customerTin, p), ilike(invoices.number, p))!);
      }
      const where = and(...conds);
      const base = () =>
        tx
          .select({ r: receipts, number: invoices.number })
          .from(receipts)
          .leftJoin(invoices, and(eq(invoices.companyId, receipts.companyId), eq(invoices.id, receipts.sourceId)));
      const rows = await base()
        .where(where)
        .orderBy(desc(receipts.createdAt), asc(receipts.id))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const [{ n }] = await tx
        .select({ n: count() })
        .from(receipts)
        .leftJoin(invoices, and(eq(invoices.companyId, receipts.companyId), eq(invoices.id, receipts.sourceId)))
        .where(where);
      return { items: rows.map((x) => toDto(x.r, x.number, false)), total: Number(n), page: q.page, pageSize: q.pageSize };
    });
  }

  get(companyId: string, id: string): Promise<Receipt> {
    return this.dbs.withTenant(companyId, (tx) => this.load(tx, companyId, id));
  }

  // ---------------------------------------------------------------- issue

  async issue(companyId: string, userId: string, input: IssueReceiptInput): Promise<Receipt> {
    const settings = await this.dbs.withTenant(companyId, (tx) => this.settings.find(tx, companyId));
    if (!settings?.enabled) throw new ConflictException('e-barimt идэвхжээгүй байна — эхлээд тохиргоог хийнэ үү');
    const id = await this.createPending(companyId, userId, settings, input);
    return this.dispatch(companyId, id, settings);
  }

  /** Нэхэмжлэх батлагдахад автоматаар хэвлэнэ. Ямар ч алдаа нэхэмжлэхийг эвдэхгүй (лог + failed мөр). */
  @OnEvent(SALES_INVOICE_POSTED, { promisify: true })
  async onInvoicePosted(ev: SalesInvoiceEvent): Promise<void> {
    try {
      const settings = await this.dbs.withTenant(ev.companyId, (tx) => this.settings.find(tx, ev.companyId));
      if (!settings?.enabled || !settings.autoIssue) return;
      const id = await this.createPending(ev.companyId, ev.userId, settings, { invoiceId: ev.invoiceId, paymentCode: 'CASH' });
      await this.dispatch(ev.companyId, id, settings);
    } catch (err) {
      this.logger.warn(`Auto-issue failed for invoice ${ev.invoiceId}: ${(err as Error)?.message}`);
    }
  }

  /** Нэхэмжлэх цуцлагдахад хэвлэгдсэн баримтыг автоматаар буцаана */
  @OnEvent(SALES_INVOICE_CANCELLED, { promisify: true })
  async onInvoiceCancelled(ev: SalesInvoiceEvent): Promise<void> {
    try {
      const row = await this.dbs.withTenant(ev.companyId, async (tx) => {
        const [r] = await tx
          .select()
          .from(receipts)
          .where(and(eq(receipts.companyId, ev.companyId), eq(receipts.sourceId, ev.invoiceId), eq(receipts.status, 'issued')));
        return r;
      });
      if (row) await this.returnReceipt(ev.companyId, row.id);
    } catch (err) {
      this.logger.warn(`Auto-return failed for invoice ${ev.invoiceId}: ${(err as Error)?.message}`);
    }
  }

  async retry(companyId: string, id: string): Promise<Receipt> {
    const settings = await this.dbs.withTenant(companyId, async (tx) => {
      const s = await this.settings.find(tx, companyId);
      const row = await this.lock(tx, companyId, id);
      if (row.status !== 'failed') throw new ConflictException('Зөвхөн амжилтгүй баримтыг дахин оролдох боломжтой');
      const [inv] = await tx
        .select({ status: invoices.status })
        .from(invoices)
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, row.sourceId)));
      if (inv?.status !== 'posted') throw new ConflictException('Нэхэмжлэх батлагдсан төлөвтэй биш тул баримт хэвлэх боломжгүй');
      if (!s?.enabled) throw new ConflictException('e-barimt идэвхжээгүй байна');
      await tx
        .update(receipts)
        .set({ status: 'pending', attempts: row.attempts + 1, updatedAt: new Date() })
        .where(and(eq(receipts.companyId, companyId), eq(receipts.id, id)));
      return s;
    });
    return this.dispatch(companyId, id, settings);
  }

  async returnReceipt(companyId: string, id: string): Promise<Receipt> {
    const { row, settings } = await this.dbs.withTenant(companyId, async (tx) => {
      const r = await this.lock(tx, companyId, id);
      if (r.status !== 'issued') throw new ConflictException('Зөвхөн хэвлэгдсэн баримтыг буцаах боломжтой');
      return { row: r, settings: await this.settings.find(tx, companyId) };
    });
    const cfg = cfgOf(settings ?? { posApiBaseUrl: 'http://localhost:7080' });
    try {
      await this.pos.returnReceipt(cfg, { id: row.ddtd!, date: row.posDate ?? row.issuedAt!.toISOString().slice(0, 19).replace('T', ' ') });
    } catch (err) {
      const message = errMessage(err);
      await this.dbs.withTenant(companyId, (tx) =>
        tx
          .update(receipts)
          .set({ error: message, updatedAt: new Date() })
          .where(and(eq(receipts.companyId, companyId), eq(receipts.id, id))),
      );
      throw new BadGatewayException(`Баримтыг буцааж чадсангүй: ${message}`);
    }
    return this.dbs.withTenant(companyId, async (tx) => {
      const now = new Date();
      await tx
        .update(receipts)
        .set({ status: 'returned', returnedAt: now, error: null, updatedAt: now })
        .where(and(eq(receipts.companyId, companyId), eq(receipts.id, id)));
      return this.load(tx, companyId, id);
    });
  }

  // ---------------------------------------------------------------- PosAPI info

  async status(companyId: string): Promise<EbarimtStatus> {
    const s = await this.dbs.withTenant(companyId, (tx) => this.settings.find(tx, companyId));
    try {
      return await this.pos.getInfo(cfgOf(s ?? { posApiBaseUrl: 'http://localhost:7080' }));
    } catch (err) {
      throw new BadGatewayException(errMessage(err));
    }
  }

  async sendData(companyId: string): Promise<EbarimtSendDataResult> {
    const s = await this.dbs.withTenant(companyId, (tx) => this.settings.find(tx, companyId));
    try {
      return await this.pos.sendData(cfgOf(s ?? { posApiBaseUrl: 'http://localhost:7080' }));
    } catch (err) {
      throw new BadGatewayException(errMessage(err));
    }
  }

  // ---------------------------------------------------------------- internals

  /** Нэхэмжлэхийг шалгаж payload бэлтгэн `pending` мөр (attempts=1) нэмнэ. Идэвхтэй мөр байвал 409. */
  private async createPending(companyId: string, userId: string, s: SettingsRow, input: Pick<IssueReceiptInput, 'invoiceId' | 'paymentCode'> & Partial<IssueReceiptInput>): Promise<string> {
    if (!s.merchantTin || !s.districtCode) throw new ConflictException('e-barimt тохиргоонд ТТД болон дүүргийн код дутуу байна');
    const prep = await this.dbs.withTenant(companyId, async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, input.invoiceId), eq(invoices.kind, 'sales')));
      if (!inv) throw new NotFoundException('Нэхэмжлэх олдсонгүй');
      if (inv.status !== 'posted') throw new ConflictException('Зөвхөн батлагдсан борлуулалтын нэхэмжлэхэд баримт хэвлэнэ');
      const [active] = await tx
        .select({ id: receipts.id })
        .from(receipts)
        .where(and(eq(receipts.companyId, companyId), eq(receipts.sourceId, inv.id), sql`${receipts.status} <> 'returned'`));
      if (active) throw new ConflictException(ACTIVE_CONFLICT);
      const lines = await tx
        .select()
        .from(invoiceLines)
        .where(and(eq(invoiceLines.companyId, companyId), eq(invoiceLines.invoiceId, inv.id)))
        .orderBy(asc(invoiceLines.lineNo));
      const [partner] = await tx
        .select({ type: partners.type, isVatPayer: partners.isVatPayer, regNo: partners.registrationNumber })
        .from(partners)
        .where(and(eq(partners.companyId, companyId), eq(partners.id, inv.partnerId)));
      return { inv, lines, partner };
    });
    if (!prep.lines.length) throw new BadRequestException('Нэхэмжлэхэд мөр байхгүй байна');

    let tin = input.customerTin ?? null;
    const p = prep.partner;
    if (!tin && p && p.type === 'organization' && p.isVatPayer && p.regNo) tin = await this.tins.resolve(p.regNo).catch(() => null);
    const type = input.customerTin
      ? 'B2B_RECEIPT'
      : selectReceiptType({ partnerType: p?.type ?? 'individual', partnerIsVatPayer: !!p?.isVatPayer, tin });

    const payload = buildReceiptPayload({
      merchantTin: s.merchantTin,
      districtCode: s.districtCode,
      branchNo: s.branchNo,
      posNo: s.posNo,
      classificationCode: s.defaultClassificationCode,
      measureUnit: s.defaultMeasureUnit,
      lines: prep.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        vatTreatment: l.vatTreatment,
        totalAmount: l.totalAmount,
        vatAmount: l.vatAmount,
      })),
      type,
      customerTin: tin,
      consumerNo: input.consumerNo ?? null,
      paymentCode: input.paymentCode ?? 'CASH',
      billIdSuffix: newBillIdSuffix(),
    });

    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [row] = await tx
          .insert(receipts)
          .values({
            companyId,
            sourceType: 'sales_invoice',
            sourceId: prep.inv.id,
            type,
            customerTin: payload.customerTin ?? null,
            consumerNo: payload.consumerNo ?? null,
            totalAmount: payload.totalAmount,
            vatAmount: payload.totalVAT,
            cityTaxAmount: payload.totalCityTax,
            payload,
            status: 'pending',
            attempts: 1,
            createdBy: userId,
          })
          .returning({ id: receipts.id });
        return row.id;
      });
    } catch (err) {
      if ((err as { code?: string; cause?: { code?: string } })?.code === '23505' || (err as { cause?: { code?: string } })?.cause?.code === '23505') {
        throw new ConflictException(ACTIVE_CONFLICT);
      }
      throw err;
    }
  }

  /** `pending` мөрийн payload-ыг PosAPI руу илгээж үр дүнг (issued/failed) хадгална. DB transaction-г HTTP-ийн үед нээхгүй. */
  private async dispatch(companyId: string, id: string, s: SettingsRow): Promise<Receipt> {
    const row = await this.dbs.withTenant(companyId, (tx) => this.lock(tx, companyId, id));
    try {
      const res = await this.pos.createReceipt(cfgOf(s), row.payload as PosReceiptPayload);
      return await this.dbs.withTenant(companyId, async (tx) => {
        const now = new Date();
        await tx
          .update(receipts)
          .set({
            status: 'issued',
            ddtd: res.id,
            lottery: res.lottery ?? null,
            qrData: res.qrData ?? null,
            posDate: res.date,
            error: null,
            issuedAt: now,
            updatedAt: now,
          })
          .where(and(eq(receipts.companyId, companyId), eq(receipts.id, id)));
        return this.load(tx, companyId, id);
      });
    } catch (err) {
      const message = errMessage(err);
      this.logger.warn(`Receipt ${id} issue failed: ${message}`);
      return this.dbs.withTenant(companyId, async (tx) => {
        await tx
          .update(receipts)
          .set({ status: 'failed', error: message, updatedAt: new Date() })
          .where(and(eq(receipts.companyId, companyId), eq(receipts.id, id)));
        return this.load(tx, companyId, id);
      });
    }
  }

  private async lock(tx: Tx, companyId: string, id: string): Promise<ReceiptRow> {
    const [row] = await tx
      .select()
      .from(receipts)
      .where(and(eq(receipts.companyId, companyId), eq(receipts.id, id)))
      .for('update');
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  private async load(tx: Tx, companyId: string, id: string): Promise<Receipt> {
    const [x] = await tx
      .select({ r: receipts, number: invoices.number })
      .from(receipts)
      .leftJoin(invoices, and(eq(invoices.companyId, receipts.companyId), eq(invoices.id, receipts.sourceId)))
      .where(and(eq(receipts.companyId, companyId), eq(receipts.id, id)));
    if (!x) throw new NotFoundException(NOT_FOUND);
    return toDto(x.r, x.number, true);
  }
}

function errMessage(err: unknown): string {
  if (err instanceof PosApiError) return err.message;
  return 'PosAPI-тай холбогдох үед тодорхойгүй алдаа гарлаа';
}

function toDto(r: ReceiptRow, sourceNumber: string | null, withPayload: boolean): Receipt {
  return {
    id: r.id,
    sourceType: r.sourceType,
    sourceId: r.sourceId,
    sourceNumber,
    type: r.type,
    customerTin: r.customerTin,
    consumerNo: r.consumerNo,
    totalAmount: new Decimal(r.totalAmount).toFixed(2),
    vatAmount: new Decimal(r.vatAmount).toFixed(2),
    cityTaxAmount: new Decimal(r.cityTaxAmount).toFixed(2),
    status: r.status,
    ddtd: r.ddtd,
    lottery: r.lottery,
    qrData: r.qrData,
    error: r.error,
    attempts: r.attempts,
    issuedAt: r.issuedAt ? r.issuedAt.toISOString() : null,
    returnedAt: r.returnedAt ? r.returnedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    ...(withPayload ? { payload: r.payload } : {}),
  };
}
