import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, Invoice, InvoiceLineInput, Partner } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

let regSeq = 7100000;

const errorOf = async (p: Promise<unknown>, status: number): Promise<ApiRequestError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiRequestError);
  expect((err as ApiRequestError).status).toBe(status);
  return err as ApiRequestError;
};

describe('mock invoicing API', () => {
  let api: ApiClient;
  let byCode: (code: string) => string;
  let customer: Partner;
  let supplier: Partner;
  let bankId: string;

  async function newCompany(isVatPayer: boolean) {
    const c = await api.createCompany({
      name: 'Нэхэмжлэх ХХК',
      registrationNumber: String(regSeq++),
      isVatPayer,
      fiscalYearStartMonth: 1,
      startYear: 2026,
    });
    companyStore.set(c.id);
    const accounts = await api.listAccounts();
    byCode = (code) => accounts.find((a: Account) => a.code === code)!.id;
    customer = await api.createPartner({ type: 'organization', name: 'Худалдан авагч ХХК', registrationNumber: String(regSeq++), isVatPayer: true, isCustomer: true, isSupplier: false, bankAccounts: [] });
    supplier = await api.createPartner({ type: 'organization', name: 'Нийлүүлэгч ХХК', registrationNumber: String(regSeq++), isVatPayer: true, isCustomer: false, isSupplier: true, bankAccounts: [] });
    const bank = await api.createCashBankAccount({ kind: 'bank', name: 'Хаан банк', accountId: byCode('1102'), bankName: 'Хаан банк', bankAccountNumber: '5000111222' });
    bankId = bank.id;
  }

  const salesLine = (patch: Partial<InvoiceLineInput> = {}): InvoiceLineInput => ({
    description: 'Бараа',
    accountId: byCode('6101'),
    quantity: '2',
    unitPrice: '1000.00',
    vatTreatment: 'standard',
    itemId: null,
    ...patch,
  });
  const purchaseLine = (patch: Partial<InvoiceLineInput> = {}): InvoiceLineInput => ({
    description: 'Худалдан авалт',
    accountId: byCode('7107'),
    quantity: '1',
    unitPrice: '500.00',
    itemId: null,
    vatTreatment: 'standard',
    ...patch,
  });

  const draftSales = (lines = [salesLine()], extra: Record<string, unknown> = {}) =>
    api.createInvoice('sales', { warehouseId: null, partnerId: customer.id, date: '2026-03-10', dueDate: '2026-04-10', lines, ...extra });

  /** Батлагдсан орлогын (receipt) баримт: харьцсан данс = авлага */
  async function postedReceipt(amount: string, partnerId = customer.id, counter = '1201') {
    const d = await api.createCashDocument({
      type: 'receipt',
      cashBankAccountId: bankId,
      date: '2026-03-20',
      counterAccountId: byCode(counter),
      partnerId,
      amount,
      description: 'Төлбөр',
    });
    return api.postCashDocument(d.id);
  }

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    await newCompany(true);
  });

  it('creates a draft with per-line half-up VAT and header totals', async () => {
    const inv = await draftSales([
      salesLine({ quantity: '1', unitPrice: '0.05' }),
      salesLine({ quantity: '1', unitPrice: '0.05' }),
      salesLine({ quantity: '1', unitPrice: '0.05' }),
      salesLine({ quantity: '2', unitPrice: '1000.00', vatTreatment: 'zero' }),
    ]);
    expect(inv.status).toBe('draft');
    expect(inv.number).toBeNull();
    expect(inv.lines.map((l) => l.vatAmount)).toEqual(['0.01', '0.01', '0.01', '0.00']);
    expect(inv.lines[3]).toMatchObject({ vatRate: '0.00', netAmount: '2000.00', totalAmount: '2000.00' });
    expect(inv.netAmount).toBe('2000.15');
    expect(inv.vatAmount).toBe('0.03');
    expect(inv.totalAmount).toBe('2000.18');
    expect(inv.dueDate).toBe('2026-04-10');
  });

  it('validates partner role, account type, due date and non-VAT-payer restriction', async () => {
    await errorOf(api.createInvoice('sales', { warehouseId: null, partnerId: supplier.id, date: '2026-03-10', lines: [salesLine()] }), 400);
    await errorOf(draftSales([salesLine({ accountId: byCode('7107') })]), 400);
    await errorOf(api.createInvoice('purchase', { warehouseId: null, partnerId: supplier.id, date: '2026-03-10', lines: [purchaseLine({ accountId: byCode('6101') })] }), 400);
    await errorOf(draftSales([salesLine()], { dueDate: '2026-03-01' }), 400);
    await errorOf(draftSales([]), 400);

    await newCompany(false);
    await errorOf(draftSales([salesLine({ vatTreatment: 'standard' })]), 400);
    const ok = await draftSales([salesLine({ vatTreatment: 'none' })]);
    expect(ok.vatAmount).toBe('0.00');
    expect(ok.totalAmount).toBe('2000.00');
  });

  it('defaults due date to the invoice date', async () => {
    const inv = await api.createInvoice('sales', { warehouseId: null, partnerId: customer.id, date: '2026-03-10', lines: [salesLine()] });
    expect(inv.dueDate).toBe('2026-03-10');
  });

  it('posts a sales invoice: БН- numbering + balanced invoicing journal entry with partner on AR line', async () => {
    const d = await draftSales();
    const posted = await api.postInvoice('sales', d.id);
    expect(posted.status).toBe('posted');
    expect(posted.number).toBe('БН-2026-000001');
    expect(posted.totalAmount).toBe('2200.00');
    expect(posted.outstanding).toBe('2200.00');
    expect(posted.paymentStatus).toBe('unpaid');
    expect(posted.partyAccountId).toBe(byCode('1201'));

    const entry = await api.getJournalEntry(posted.journalEntryId!);
    expect(entry.source).toBe('invoicing');
    expect(entry.status).toBe('posted');
    expect(entry.reference).toBe('БН-2026-000001');
    const dt = entry.lines.filter((l) => l.debit !== '0.00');
    const kt = entry.lines.filter((l) => l.credit !== '0.00');
    expect(dt).toHaveLength(1);
    expect(dt[0]).toMatchObject({ accountId: byCode('1201'), debit: '2200.00', partnerId: customer.id });
    expect(kt.find((l) => l.accountId === byCode('6101'))).toMatchObject({ credit: '2000.00' });
    expect(kt.find((l) => l.accountId === byCode('3111'))).toMatchObject({ credit: '200.00' });

    // Дараагийн дугаар
    const second = await api.postInvoice('sales', (await draftSales()).id);
    expect(second.number).toBe('БН-2026-000002');
    // Ноорог биш бол засах, устгах, дахин батлах боломжгүй
    await errorOf(api.deleteInvoice('sales', posted.id), 409);
    await errorOf(api.postInvoice('sales', posted.id), 409);
    await errorOf(api.updateInvoice('sales', posted.id, { warehouseId: null, partnerId: customer.id, date: '2026-03-10', lines: [salesLine()] }), 409);
  });

  it('posts a purchase invoice with input VAT (payer) or VAT-inclusive cost (non-payer)', async () => {
    const p = await api.postInvoice('purchase', (await api.createInvoice('purchase', { warehouseId: null, partnerId: supplier.id, date: '2026-03-10', supplierInvoiceNumber: 'S-77', lines: [purchaseLine()] })).id);
    expect(p.number).toBe('ХН-2026-000001');
    expect(p.supplierInvoiceNumber).toBe('S-77');
    expect(p.vatDeductible).toBe(true);
    const e = await api.getJournalEntry(p.journalEntryId!);
    expect(e.lines.find((l) => l.accountId === byCode('7107'))).toMatchObject({ debit: '500.00' });
    expect(e.lines.find((l) => l.accountId === byCode('1203'))).toMatchObject({ debit: '50.00' });
    expect(e.lines.find((l) => l.accountId === byCode('3101'))).toMatchObject({ credit: '550.00', partnerId: supplier.id });

    await newCompany(false);
    const np = await api.postInvoice('purchase', (await api.createInvoice('purchase', { warehouseId: null, partnerId: supplier.id, date: '2026-03-10', lines: [purchaseLine({ vatTreatment: 'none' })] })).id);
    expect(np.vatDeductible).toBe(false);
    const ne = await api.getJournalEntry(np.journalEntryId!);
    expect(ne.lines).toHaveLength(2);
    expect(ne.lines.find((l) => l.accountId === byCode('7107'))).toMatchObject({ debit: '500.00' });
  });

  it('returns 404 for unknown ids and ids of another kind', async () => {
    await errorOf(api.getInvoice('sales', '00000000-0000-4000-8000-000000000999'), 404);
    const d = await draftSales();
    await errorOf(api.getInvoice('purchase', d.id), 404);
  });

  it('applies allocation rules and limits, and updates payment status', async () => {
    const inv = await api.postInvoice('sales', (await draftSales()).id); // 2200.00
    const receipt = await postedReceipt('1000.00');

    const list = await api.listUnallocatedPayments({ partnerId: customer.id, kind: 'sales' });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ cashDocumentId: receipt.id, unallocatedAmount: '1000.00', counterAccountId: byCode('1201') });
    expect(await api.listUnallocatedPayments({ partnerId: customer.id, kind: 'purchase' })).toHaveLength(0);

    // дүн ≤ баримтын үлдэгдэл
    const tooMuchDoc = await errorOf(api.createAllocation({ cashDocumentId: receipt.id, invoiceId: inv.id, amount: '1000.01' }), 400);
    expect(String(tooMuchDoc.message)).toContain('баримтын');
    const alloc = await api.createAllocation({ cashDocumentId: receipt.id, invoiceId: inv.id, amount: '600.00' });
    expect(alloc).toMatchObject({ amount: '600.00', isActive: true, invoiceNumber: inv.number, cashDocumentNumber: receipt.number });

    let cur = await api.getInvoice('sales', inv.id);
    expect(cur).toMatchObject({ paidAmount: '600.00', outstanding: '1600.00', paymentStatus: 'partial' });
    expect(cur.allocations).toHaveLength(1);
    expect((await api.listUnallocatedPayments({ partnerId: customer.id, kind: 'sales' }))[0].unallocatedAmount).toBe('400.00');
    await errorOf(api.createAllocation({ cashDocumentId: receipt.id, invoiceId: inv.id, amount: '400.01' }), 400);

    // дүн ≤ нэхэмжлэхийн үлдэгдэл
    const big = await postedReceipt('5000.00');
    await errorOf(api.createAllocation({ cashDocumentId: big.id, invoiceId: inv.id, amount: '1600.01' }), 400);
    await api.createAllocation({ cashDocumentId: big.id, invoiceId: inv.id, amount: '1600.00' });
    cur = await api.getInvoice('sales', inv.id);
    expect(cur).toMatchObject({ paidAmount: '2200.00', outstanding: '0.00', paymentStatus: 'paid' });

    // Тулгалт хасвал үлдэгдэл сэргэнэ
    await api.deleteAllocation(alloc.id);
    cur = await api.getInvoice('sales', inv.id);
    expect(cur).toMatchObject({ outstanding: '600.00', paymentStatus: 'partial' });
    await errorOf(api.deleteAllocation(alloc.id), 404);
  });

  it('rejects allocations with the wrong partner, direction, account or status', async () => {
    const inv = await api.postInvoice('sales', (await draftSales()).id);
    const other = await api.createPartner({ type: 'organization', name: 'Бусад ХХК', registrationNumber: String(regSeq++), isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] });
    const otherPartnerDoc = await postedReceipt('100.00', other.id);
    await errorOf(api.createAllocation({ cashDocumentId: otherPartnerDoc.id, invoiceId: inv.id, amount: '100.00' }), 400);

    const wrongAccountDoc = await postedReceipt('100.00', customer.id, '1202');
    await errorOf(api.createAllocation({ cashDocumentId: wrongAccountDoc.id, invoiceId: inv.id, amount: '100.00' }), 400);

    const payment = await api.postCashDocument(
      (
        await api.createCashDocument({
          type: 'payment',
          cashBankAccountId: bankId,
          date: '2026-03-20',
          counterAccountId: byCode('1201'),
          partnerId: customer.id,
          amount: '100.00',
          description: 'Зарлага',
        })
      ).id,
    );
    await errorOf(api.createAllocation({ cashDocumentId: payment.id, invoiceId: inv.id, amount: '100.00' }), 400);

    const draftDoc = await api.createCashDocument({
      type: 'receipt',
      cashBankAccountId: bankId,
      date: '2026-03-20',
      counterAccountId: byCode('1201'),
      partnerId: customer.id,
      amount: '100.00',
      description: 'Ноорог',
    });
    await errorOf(api.createAllocation({ cashDocumentId: draftDoc.id, invoiceId: inv.id, amount: '100.00' }), 409);
    const draftInv = await draftSales();
    const okDoc = await postedReceipt('100.00');
    await errorOf(api.createAllocation({ cashDocumentId: okDoc.id, invoiceId: draftInv.id, amount: '100.00' }), 409);
  });

  it('blocks cancel while allocated; cancel reverses the journal entry; cancelled receipt voids the allocation', async () => {
    const inv = await api.postInvoice('sales', (await draftSales()).id);
    const receipt = await postedReceipt('2200.00');
    const alloc = await api.createAllocation({ cashDocumentId: receipt.id, invoiceId: inv.id, amount: '2200.00' });
    const blocked = await errorOf(api.cancelInvoice('sales', inv.id, { date: '2026-03-25' }), 409);
    expect(String(blocked.message)).toContain('тулгалт');

    // Мөнгөн баримт цуцлагдвал тулгалт тооцогдохгүй → нэхэмжлэх дахин төлөгдөөгүй болно
    await api.cancelCashDocument(receipt.id, { date: '2026-03-22' });
    const afterReceiptCancel = await api.getInvoice('sales', inv.id);
    expect(afterReceiptCancel).toMatchObject({ paidAmount: '0.00', outstanding: '2200.00', paymentStatus: 'unpaid' });
    expect(afterReceiptCancel.allocations[0]).toMatchObject({ id: alloc.id, isActive: false });

    await errorOf(api.cancelInvoice('sales', inv.id, { date: '2026-03-01' }), 400); // огнооноос өмнө
    const cancelled = await api.cancelInvoice('sales', inv.id, { date: '2026-03-25', reason: 'Буруу' });
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelDate: '2026-03-25', cancelReason: 'Буруу', outstanding: '0.00' });
    const rev = await api.getJournalEntry(cancelled.reversalEntryId!);
    expect(rev.source).toBe('invoicing');
    expect(rev.reversalOfId).toBe(inv.journalEntryId);
    expect(rev.reference).toBe(inv.number);
    await errorOf(api.cancelInvoice('sales', inv.id, { date: '2026-03-26' }), 409);
    // Цуцлагдсан нэхэмжлэхэд тулгах боломжгүй
    const r2 = await postedReceipt('10.00');
    await errorOf(api.createAllocation({ cashDocumentId: r2.id, invoiceId: inv.id, amount: '10.00' }), 409);
  });

  it('deletes only drafts and lists with filters', async () => {
    const d1 = await draftSales();
    const posted = await api.postInvoice('sales', (await draftSales()).id);
    await api.deleteInvoice('sales', d1.id);
    await errorOf(api.getInvoice('sales', d1.id), 404);
    const all = await api.listInvoices('sales', {});
    expect(all.total).toBe(1);
    expect((await api.listInvoices('sales', { status: 'draft' })).total).toBe(0);
    expect((await api.listInvoices('sales', { paymentStatus: 'unpaid' })).items[0].id).toBe(posted.id);
    expect((await api.listInvoices('sales', { partnerId: customer.id, from: '2026-03-11' })).total).toBe(0);
    expect((await api.listInvoices('sales', { search: 'БН-2026-000001' })).total).toBe(1);
    expect((await api.listInvoices('purchase', {})).total).toBe(0);
  });

  it('builds the aging report from outstanding amounts', async () => {
    const a = await api.postInvoice('sales', (await draftSales()).id); // due 2026-04-10, 2200
    const b = await api.postInvoice('sales', (await draftSales([salesLine({ unitPrice: '500.00', quantity: '1', vatTreatment: 'none' })], { date: '2026-03-12', dueDate: '2026-06-30' })).id); // 500
    const receipt = await postedReceipt('400.00');
    await api.createAllocation({ cashDocumentId: receipt.id, invoiceId: a.id, amount: '400.00' });

    const r = await api.getAgingReport({ kind: 'sales', asOf: '2026-05-20' });
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ partnerId: customer.id, days31to60: '1800.00', current: '500.00', total: '2300.00' });
    expect(r.rows[0].invoices.find((i) => i.invoiceId === a.id)).toMatchObject({ daysPastDue: 40, bucket: 'days31to60', outstanding: '1800.00' });
    expect(r.rows[0].invoices.find((i) => i.invoiceId === b.id)?.bucket).toBe('current');
    expect(r.totals.total).toBe('2300.00');
    expect((await api.getAgingReport({ kind: 'purchase', asOf: '2026-05-20' })).rows).toHaveLength(0);
  });

  it('builds the VAT register with payable/refundable result and cancellations', async () => {
    await api.postInvoice('sales', (await draftSales()).id); // VAT 200
    const purchase = await api.postInvoice('purchase', (await api.createInvoice('purchase', { warehouseId: null, partnerId: supplier.id, date: '2026-03-15', lines: [purchaseLine({ unitPrice: '1000.00' })] })).id); // VAT 100
    let reg = await api.getVatRegister({ year: 2026, month: 3 });
    expect(reg.from).toBe('2026-03-01');
    expect(reg.to).toBe('2026-03-31');
    expect(reg.output.totals).toMatchObject({ taxableNet: '2000.00', vat: '200.00' });
    expect(reg.input.totals).toMatchObject({ taxableNet: '1000.00', vat: '100.00' });
    expect(reg).toMatchObject({ outputVat: '200.00', inputVat: '100.00', difference: '100.00', result: 'payable' });

    await api.cancelInvoice('purchase', purchase.id, { date: '2026-04-02' });
    reg = await api.getVatRegister({ year: 2026, month: 4 });
    expect(reg.input.rows[0]).toMatchObject({ isCancellation: true, vat: '-100.00' });
    expect(reg).toMatchObject({ outputVat: '0.00', inputVat: '-100.00', difference: '100.00', result: 'payable' });
    expect((await api.getVatRegister({ year: 2026, month: 3 })).inputVat).toBe('100.00');
  });

  it('builds the statement of account with opening, lines and allocated invoices', async () => {
    const inv = await api.postInvoice('sales', (await draftSales()).id); // Dt 2200 on 03-10
    const receipt = await postedReceipt('1000.00'); // Kt 1000 on 03-20
    await api.createAllocation({ cashDocumentId: receipt.id, invoiceId: inv.id, amount: '1000.00' });

    const s = await api.getStatementOfAccount({ partnerId: customer.id, accountId: byCode('1201'), from: '2026-03-01', to: '2026-03-31' });
    expect(s.partner.id).toBe(customer.id);
    expect(s).toMatchObject({ openingDebit: '0.00', openingCredit: '0.00', totalDebit: '2200.00', totalCredit: '1000.00', closingDebit: '1200.00', closingCredit: '0.00' });
    expect(s.lines.map((l) => l.kind)).toEqual(['invoice', 'payment']);
    expect(s.lines[0]).toMatchObject({ documentId: inv.id, documentNumber: inv.number, debit: '2200.00', balance: '2200.00' });
    expect(s.lines[1]).toMatchObject({ documentNumber: receipt.number, credit: '1000.00', balance: '1200.00', allocatedInvoices: [inv.number] });

    // Дараагийн хугацаанд эхний үлдэгдэл шилжинэ
    const next = await api.getStatementOfAccount({ partnerId: customer.id, accountId: byCode('1201'), from: '2026-04-01', to: '2026-04-30' });
    expect(next).toMatchObject({ openingDebit: '1200.00', openingCredit: '0.00', closingDebit: '1200.00', lines: [] });

    // ЕД-ийн харилцагчийн үлдэгдэлтэй таарна
    const pb = await api.getPartnerBalances({ from: '2026-03-01', to: '2026-03-31', accountId: byCode('1201'), partnerId: customer.id });
    expect(pb.rows[0]).toMatchObject({ closingDebit: '1200.00' });
  });

  it('settings: defaults, validation and update', async () => {
    const s = await api.getInvoicingSettings();
    expect(s.arAccount?.code).toBe('1201');
    expect(s.apAccount?.code).toBe('3101');
    expect(s.companyIsVatPayer).toBe(true);
    await errorOf(
      api.updateInvoicingSettings({
        arAccountId: byCode('3101'),
        apAccountId: byCode('3101'),
        outputVatAccountId: byCode('3111'),
        inputVatAccountId: byCode('1203'),
        defaultRevenueAccountId: null,
        defaultExpenseAccountId: null,
      }),
      400,
    );
    const updated = await api.updateInvoicingSettings({
      arAccountId: byCode('1202'),
      apAccountId: byCode('3101'),
      outputVatAccountId: byCode('3111'),
      inputVatAccountId: byCode('1203'),
      defaultRevenueAccountId: byCode('6102'),
      defaultExpenseAccountId: null,
    });
    expect(updated.arAccount?.code).toBe('1202');
    expect(updated.defaultRevenueAccount?.code).toBe('6102');
    expect((await api.listTaxRates('VAT'))[0]).toMatchObject({ code: 'VAT', rate: '10.00' });
    const posted = await api.postInvoice('sales', (await draftSales()).id);
    expect(posted.partyAccountId).toBe(byCode('1202'));
  });

  it('type check: invoice shape', async () => {
    const inv: Invoice = await draftSales();
    expect(inv.allocations).toEqual([]);
  });

  describe('inventory integration', () => {
    const mkItem = async () => {
      await newCompany(true);
      const wh = (await api.listWarehouses())[0];
      const item = await api.createItem({ code: 'T-1', name: 'Тест бараа', type: 'goods', unit: 'ш', barcode: null, inventoryAccountId: null, salesPrice: '1500.00', isActive: true });
      return { wh, item };
    };
    const itemLine = (itemId: string, patch: Partial<InvoiceLineInput> = {}) => ({ ...purchaseLine({ quantity: '10', unitPrice: '100.00', itemId, ...patch }) });

    it('requires a warehouse when a line has an item', async () => {
      const { item } = await mkItem();
      await errorOf(api.createInvoice('purchase', { partnerId: supplier.id, date: '2026-03-10', warehouseId: null, lines: [itemLine(item.id)] }), 400);
    });

    it('purchase posting creates a linked receipt without its own journal; cancel cancels it', async () => {
      const { wh, item } = await mkItem();
      const d = await api.createInvoice('purchase', { partnerId: supplier.id, date: '2026-03-10', warehouseId: wh.id, lines: [itemLine(item.id)] });
      const posted = await api.postInvoice('purchase', d.id);
      expect(posted.warehouse?.id).toBe(wh.id);
      expect(posted.lines[0].item?.code).toBe('T-1');
      expect(posted.inventoryDocument).toMatchObject({ status: 'posted' });
      const doc = await api.getInventoryDocument(posted.inventoryDocument!.id);
      expect(doc.type).toBe('receipt');
      expect(doc.journalEntryId).toBeNull();
      expect(doc.sourceInvoice).toMatchObject({ id: posted.id, kind: 'purchase', number: posted.number });
      expect(doc.lines[0].amount).toBe('1000.00');
      expect((await api.getItem(item.id)).quantityOnHand).toBe('10');
      // inventory-оос засах/цуцлах хориотой
      await errorOf(api.cancelInventoryDocument(doc.id, { date: '2026-03-11', reason: '' }), 409);
      await errorOf(api.deleteInventoryDocument(doc.id), 409);
      const cancelled = await api.cancelInvoice('purchase', posted.id, { date: '2026-03-11' });
      expect(cancelled.inventoryDocument?.status).toBe('cancelled');
      expect((await api.getItem(item.id)).quantityOnHand).toBe('0');
    });

    it('sales posting issues stock with a COGS journal at average cost and 409s when insufficient', async () => {
      const { wh, item } = await mkItem();
      await api.postInvoice('purchase', (await api.createInvoice('purchase', { partnerId: supplier.id, date: '2026-03-10', warehouseId: wh.id, lines: [itemLine(item.id)] })).id);
      const tooMany = await api.createInvoice('sales', { partnerId: customer.id, date: '2026-03-12', warehouseId: wh.id, lines: [salesLine({ itemId: item.id, quantity: '11' })] });
      await errorOf(api.postInvoice('sales', tooMany.id), 409);
      expect((await api.getInvoice('sales', tooMany.id)).status).toBe('draft');
      const ok = await api.createInvoice('sales', { partnerId: customer.id, date: '2026-03-12', warehouseId: wh.id, lines: [salesLine({ itemId: item.id, quantity: '4' })] });
      const posted = await api.postInvoice('sales', ok.id);
      const doc = await api.getInventoryDocument(posted.inventoryDocument!.id);
      expect(doc.type).toBe('issue');
      expect(doc.lines[0].amount).toBe('400.00');
      expect((await api.getJournalEntry(doc.journalEntryId!)).totalDebit).toBe('400.00');
      expect((await api.getItem(item.id)).quantityOnHand).toBe('6');
      await api.cancelInvoice('sales', posted.id, { date: '2026-03-13' });
      expect((await api.getItem(item.id)).quantityOnHand).toBe('10');
    });
  });
});
