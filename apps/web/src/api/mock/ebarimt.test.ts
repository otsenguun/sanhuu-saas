import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, Partner } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { DEFAULT_EBARIMT_SETTINGS, resolveBuyer, simulatePos } from './ebarimt-logic';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

let regSeq = 7300000;

const errorOf = async (p: Promise<unknown>, status: number): Promise<ApiRequestError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiRequestError);
  expect((err as ApiRequestError).status).toBe(status);
  return err as ApiRequestError;
};

const ENABLED = { enabled: true, merchantTin: '1234567', districtCode: '0101' };
const FAILING = { ...ENABLED, posApiBaseUrl: 'http://fail.local' };

describe('ebarimt logic', () => {
  it('resolves B2B only for explicit TIN or VAT-payer organization with numeric registry', () => {
    expect(resolveBuyer(undefined).type).toBe('B2C_RECEIPT');
    expect(resolveBuyer(undefined, '1234567')).toEqual({ type: 'B2B_RECEIPT', customerTin: '1234567' });
    expect(resolveBuyer({ type: 'organization', registrationNumber: '5555555', isVatPayer: true })).toEqual({
      type: 'B2B_RECEIPT',
      customerTin: '5555555',
    });
    expect(resolveBuyer({ type: 'organization', registrationNumber: '5555555', isVatPayer: false }).type).toBe('B2C_RECEIPT');
    expect(resolveBuyer({ type: 'individual', registrationNumber: 'УБ12345678', isVatPayer: true }).type).toBe('B2C_RECEIPT');
  });

  it('simulates PosAPI: lottery only for B2C, failure when URL is unreachable', () => {
    const s = { ...DEFAULT_EBARIMT_SETTINGS, ...ENABLED };
    const b2c = simulatePos(s, 'B2C_RECEIPT', 1);
    expect(b2c.ok && b2c.lottery).toBeTruthy();
    const b2b = simulatePos(s, 'B2B_RECEIPT', 2);
    expect(b2b.ok && b2b.lottery).toBeNull();
    expect(simulatePos({ ...s, posApiBaseUrl: 'http://fail.local' }, 'B2C_RECEIPT', 3).ok).toBe(false);
  });
});

describe('mock ebarimt API', () => {
  let api: ApiClient;
  let customer: Partner;
  let revenueId: string;
  let invoiceId: string;

  const draftInvoice = (unitPrice: string) =>
    api.createInvoice('sales', {
      partnerId: customer.id,
      date: '2026-03-10',
      dueDate: '2026-04-10',
      warehouseId: null,
      lines: [{ description: 'Бараа', accountId: revenueId, quantity: '2', unitPrice, vatTreatment: 'standard', itemId: null }],
    });

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    const c = await api.createCompany({
      name: 'Баримт ХХК',
      registrationNumber: String(regSeq++),
      isVatPayer: true,
      fiscalYearStartMonth: 1,
      startYear: 2026,
    });
    companyStore.set(c.id);
    const accounts = await api.listAccounts();
    revenueId = accounts.find((a: Account) => a.code === '6101')!.id;
    customer = await api.createPartner({ type: 'individual', name: 'Иргэн', registrationNumber: null, isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] });
    invoiceId = (await api.postInvoice('sales', (await draftInvoice('1000.00')).id)).id;
  });

  it('has an inactive default setting; validates and saves it', async () => {
    const s = await api.getEbarimtSettings();
    expect(s.enabled).toBe(false);
    expect(s.updatedAt).toBeNull();
    await errorOf(api.updateEbarimtSettings({ enabled: true } as never), 400);
    const saved = await api.updateEbarimtSettings(ENABLED as never);
    expect(saved).toMatchObject({ enabled: true, merchantTin: '1234567', posNo: '001', posApiBaseUrl: 'http://localhost:7080' });
    expect(saved.updatedAt).not.toBeNull();
  });

  it('refuses to issue while disabled, for drafts, and twice for one invoice', async () => {
    await errorOf(api.issueReceipt({ invoiceId, paymentCode: 'CASH' }), 409);
    await api.updateEbarimtSettings(ENABLED as never);
    const draft = await draftInvoice('10.00');
    await errorOf(api.issueReceipt({ invoiceId: draft.id, paymentCode: 'CASH' }), 409);
    await api.issueReceipt({ invoiceId, paymentCode: 'CASH' });
    await errorOf(api.issueReceipt({ invoiceId, paymentCode: 'CASH' }), 409);
  });

  it('issues a B2C receipt with DDTD, lottery and invoice totals; B2B with explicit TIN', async () => {
    await api.updateEbarimtSettings(ENABLED as never);
    const r = await api.issueReceipt({ invoiceId, paymentCode: 'CASH' });
    expect(r).toMatchObject({ status: 'issued', type: 'B2C_RECEIPT', totalAmount: '2200.00', vatAmount: '200.00', attempts: 1 });
    expect(r.ddtd).toBeTruthy();
    expect(r.lottery).toBeTruthy();
    expect(r.sourceNumber).toBe('БН-2026-000001');
    await api.returnReceipt(r.id);
    const b2b = await api.issueReceipt({ invoiceId, customerTin: '7654321', paymentCode: 'PAYMENT_CARD' });
    expect(b2b).toMatchObject({ type: 'B2B_RECEIPT', customerTin: '7654321', lottery: null });
  });

  it('failed PosAPI gives a failed receipt that blocks reissue; retry succeeds once fixed; return rules', async () => {
    await api.updateEbarimtSettings(FAILING as never);
    const r = await api.issueReceipt({ invoiceId, paymentCode: 'CASH' });
    expect(r.status).toBe('failed');
    expect(r.error).toContain('PosAPI');
    await errorOf(api.returnReceipt(r.id), 409);
    await errorOf(api.issueReceipt({ invoiceId, paymentCode: 'CASH' }), 409);
    expect(await api.retryReceipt(r.id)).toMatchObject({ status: 'failed', attempts: 2 });
    await api.updateEbarimtSettings(ENABLED as never);
    expect(await api.retryReceipt(r.id)).toMatchObject({ status: 'issued', attempts: 3, error: null });
    await errorOf(api.retryReceipt(r.id), 409);
    const ret = await api.returnReceipt(r.id);
    expect(ret.status).toBe('returned');
    expect(ret.returnedAt).not.toBeNull();
    await errorOf(api.returnReceipt(r.id), 409);
    // буцаагдсаны дараа дахин хэвлэнэ
    expect((await api.issueReceipt({ invoiceId, paymentCode: 'CASH' })).status).toBe('issued');
  });

  it('auto-returns the receipt when the invoice is cancelled; lists with filters', async () => {
    await api.updateEbarimtSettings(ENABLED as never);
    const r = await api.issueReceipt({ invoiceId, paymentCode: 'CASH' });
    expect((await api.listReceipts({ status: 'issued', sourceId: invoiceId })).total).toBe(1);
    expect((await api.listReceipts({ search: r.ddtd!.slice(0, 10) })).total).toBe(1);
    expect((await api.listReceipts({ type: 'B2B_RECEIPT' })).total).toBe(0);
    await api.cancelInvoice('sales', invoiceId, { date: '2026-03-25' });
    expect((await api.getReceipt(r.id)).status).toBe('returned');
  });

  it('status and send-data give 502 when disabled or unreachable, ok otherwise', async () => {
    await errorOf(api.getEbarimtStatus(), 502);
    await api.updateEbarimtSettings(ENABLED as never);
    expect((await api.getEbarimtStatus()).operatorTin).toBe('1234567');
    expect((await api.sendEbarimtData()).success).toBe(true);
    await api.updateEbarimtSettings(FAILING as never);
    await errorOf(api.sendEbarimtData(), 502);
  });
});
