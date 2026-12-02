import type { BillingInvoice } from '@sanhuu/shared';
import { BillingInvoicesService } from '../../src/modules/billing/billing-invoices.service';
import { BillingLifecycleService } from '../../src/modules/billing/billing-lifecycle.service';
import { BillingReceiptsService } from '../../src/modules/billing/billing-receipts.service';
import {
  api,
  type BillingTestContext,
  callbackPath,
  createBillingTestApp,
  createCompany,
  destroyBillingTestApp,
  PLATFORM_EBARIMT_ENV,
  registerUser,
  type TestUser,
} from './billing-test-app';

jest.setTimeout(60_000);

describe('Billing: subscription e-barimt receipts (e2e)', () => {
  let ctx: BillingTestContext;
  let owner: TestUser;
  const saved: Record<string, string | undefined> = {};

  const setEnv = (on: boolean, extra: Record<string, string | undefined> = {}) => {
    for (const k of Object.keys(PLATFORM_EBARIMT_ENV)) {
      if (!(k in saved)) saved[k] = process.env[k];
      if (on) process.env[k] = PLATFORM_EBARIMT_ENV[k];
      else delete process.env[k];
    }
    for (const [k, v] of Object.entries(extra)) {
      if (!(k in saved)) saved[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  beforeAll(async () => {
    ctx = await createBillingTestApp();
    owner = await registerUser(ctx, 'rc-owner');
  });
  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await destroyBillingTestApp(ctx);
  });
  beforeEach(() => {
    ctx.pos.reset();
    ctx.tinMap.clear();
    setEnv(true);
  });

  /** Шинэ компани + нэхэмжлэх үүсгэж QPay төлбөр оруулна; callback дуудаж settle хийнэ. */
  async function payInvoice(opts: { vat: boolean; tin?: string }) {
    const companyId = await createCompany(ctx, owner, 'Баримт ХХК');
    const regNo = `R${Math.floor(Math.random() * 1e7)}`;
    await ctx.db.pool.query(`update platform.companies set is_vat_payer = $2, registration_number = $3 where id = $1`, [
      companyId,
      opts.vat,
      regNo,
    ]);
    if (opts.tin) ctx.tinMap.set(regNo, opts.tin);
    const inv = (
      await api(ctx, owner, companyId).post('/billing/checkout', { planCode: 'business', period: 'monthly' }).expect(201)
    ).body as BillingInvoice;
    ctx.qpay.pay(ctx.qpay.byInvoice(inv.id).qpayInvoiceId, inv.amount);
    await api(ctx, null).post(callbackPath(ctx, inv.id)).expect(200);
    return { companyId, invoiceId: inv.id };
  }

  const receiptRow = async (invoiceId: string) =>
    (await ctx.db.pool.query(`select * from billing.billing_receipts where invoice_id = $1`, [invoiceId])).rows;

  async function waitFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean): Promise<T> {
    for (let i = 0; i < 100; i++) {
      const v = await fn();
      if (ok(v)) return v;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('timeout');
  }

  it('B2B receipt for VAT-paying company with a TIN, visible in GET /billing/invoices', async () => {
    const { companyId, invoiceId } = await payInvoice({ vat: true, tin: '5555555' });
    await waitFor(() => receiptRow(invoiceId), (r) => r[0]?.status === 'issued');
    expect(ctx.pos.created).toHaveLength(1);
    const p = ctx.pos.created[0];
    expect(p).toMatchObject({ type: 'B2B_RECEIPT', customerTin: '5555555', totalAmount: '99000.00', totalVAT: '9000.00' });
    expect(p.payments[0].code).toBe('PAYMENT_CARD');
    expect(ctx.pos.cfgs[0]).toEqual({ baseUrl: 'http://pos.operator.test:7080', trusted: true });

    const list = (await api(ctx, owner, companyId).get('/billing/invoices').expect(200)).body as BillingInvoice[];
    expect(list[0].ebarimt).toMatchObject({
      status: 'issued',
      type: 'B2B_RECEIPT',
      ddtd: expect.stringMatching(/^BILL/),
      lottery: 'AB 12345678',
      error: null,
    });
    expect(list[0].ebarimt?.issuedAt).toBeTruthy();
  });

  it('B2C when no TIN found or company is not a VAT payer', async () => {
    const a = await payInvoice({ vat: true });
    const b = await payInvoice({ vat: false, tin: '7777777' });
    await waitFor(() => receiptRow(a.invoiceId), (r) => r[0]?.status === 'issued');
    await waitFor(() => receiptRow(b.invoiceId), (r) => r[0]?.status === 'issued');
    expect(ctx.pos.created.map((x) => x.type)).toEqual(['B2C_RECEIPT', 'B2C_RECEIPT']);
    expect(ctx.pos.created.every((x) => x.customerTin === undefined)).toBe(true);
  });

  it('feature unset → disabled, PosAPI not called', async () => {
    setEnv(false);
    const { companyId, invoiceId } = await payInvoice({ vat: true });
    const rows = await receiptRow(invoiceId);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('disabled');
    expect(ctx.pos.created).toHaveLength(0);
    const list = (await api(ctx, owner, companyId).get('/billing/invoices').expect(200)).body as BillingInvoice[];
    expect(list[0].ebarimt).toMatchObject({ status: 'disabled', ddtd: null });
  });

  it('retriable failure → pending with backoff, then run() issues it', async () => {
    ctx.pos.failCreate = 'PosAPI үйлчилгээнд холбогдож чадсангүй';
    const { invoiceId } = await payInvoice({ vat: true });
    const [r] = await waitFor(
      () => receiptRow(invoiceId),
      (x) => !!x[0]?.last_error,
    );
    expect(r).toMatchObject({ status: 'pending', attempts: 1, last_error: 'PosAPI үйлчилгээнд холбогдож чадсангүй' });
    expect(new Date(r.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 60_000);

    // Хугацаа болоогүй → run() энэ баримтыг оролдохгүй
    await ctx.app.get(BillingLifecycleService).run();
    expect((await receiptRow(invoiceId))[0].attempts).toBe(1);

    ctx.pos.failCreate = null;
    await ctx.db.pool.query(
      `update billing.billing_receipts set next_attempt_at = now() - interval '1 minute' where invoice_id = $1`,
      [invoiceId],
    );
    const res = await ctx.app.get(BillingLifecycleService).run();
    expect(res.receiptsProcessed).toBeGreaterThanOrEqual(1);
    const [after] = await receiptRow(invoiceId);
    expect(after).toMatchObject({ status: 'issued', attempts: 2, last_error: null });
    expect(ctx.pos.created[0].billIdSuffix).toBe(r.bill_id_suffix);
  });

  it('non-retriable failure → failed', async () => {
    ctx.pos.failCreate = 'PosAPI баримтыг хүлээж аваагүй: буруу ТТД';
    ctx.pos.retriable = false;
    const { invoiceId } = await payInvoice({ vat: true });
    const [r] = await waitFor(
      () => receiptRow(invoiceId),
      (x) => x[0]?.status === 'failed',
    );
    expect(r).toMatchObject({ attempts: 1, last_error: 'PosAPI баримтыг хүлээж аваагүй: буруу ТТД' });
  });

  it('misconfigured (classification code missing) → failed with clear message', async () => {
    setEnv(true, { PLATFORM_EBARIMT_CLASSIFICATION_CODE: undefined });
    const { invoiceId } = await payInvoice({ vat: true });
    const [r] = await waitFor(
      () => receiptRow(invoiceId),
      (x) => x[0]?.status === 'failed',
    );
    expect(r.last_error).toMatch(/тохиргоо дутуу/);
    expect(ctx.pos.created).toHaveLength(0);
  });

  it('concurrent attempts call PosAPI once; repeated settle/callback creates no second receipt', async () => {
    ctx.pos.delayMs = 150;
    const { invoiceId } = await payInvoice({ vat: true });
    const svc = ctx.app.get(BillingReceiptsService);
    const [row] = await receiptRow(invoiceId);
    await Promise.all([svc.attempt(row.id), svc.attempt(row.id), svc.issueForInvoice(invoiceId)]);
    await waitFor(
      () => receiptRow(invoiceId),
      (r) => r[0]?.status === 'issued',
    );
    expect(ctx.pos.created).toHaveLength(1);

    await api(ctx, null).post(callbackPath(ctx, invoiceId)).expect(200);
    await ctx.app.get(BillingInvoicesService).settle(invoiceId);
    await svc.issueForInvoice(invoiceId);
    expect(await receiptRow(invoiceId)).toHaveLength(1);
    expect(ctx.pos.created).toHaveLength(1);
  });

  it('unpaid invoice has ebarimt: null', async () => {
    const companyId = await createCompany(ctx, owner, 'Төлөгдөөгүй ХХК');
    await api(ctx, owner, companyId).post('/billing/checkout', { planCode: 'business', period: 'monthly' }).expect(201);
    const list = (await api(ctx, owner, companyId).get('/billing/invoices').expect(200)).body as BillingInvoice[];
    expect(list[0].ebarimt).toBeNull();
  });
});
