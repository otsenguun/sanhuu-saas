import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, CashBankAccount, TransactionTemplate } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

async function setup() {
  tokenStore.set(null);
  companyStore.set(null);
  const api = createMockApi({ latency: [0, 0], persist: false });
  await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
  const demo = (await api.listCompanies()).find((c) => c.role === 'owner')!;
  companyStore.set(demo.id);
  const accounts = await api.listAccounts();
  const cashAccounts = await api.listCashBankAccounts();
  const templates = await api.listTransactionTemplates();
  return { api, accounts, cashAccounts, templates };
}

const expectApiError = async (p: Promise<unknown>, status: number) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiRequestError);
  expect((err as ApiRequestError).status).toBe(status);
  return err as ApiRequestError;
};

describe('mock treasury API', () => {
  let api: ApiClient;
  let byCode: (code: string) => string;
  let cash: CashBankAccount;
  let bank: CashBankAccount;
  let tpl: (code: string) => TransactionTemplate;

  beforeEach(async () => {
    const s = await setup();
    api = s.api;
    byCode = (code) => s.accounts.find((a: Account) => a.code === code)!.id;
    cash = s.cashAccounts.find((a) => a.kind === 'cash')!;
    bank = s.cashAccounts.find((a) => a.accountCode === '1102')!;
    tpl = (code) => s.templates.find((t) => t.code === code)!;
  });

  it('posts a cash receipt: numbering + balanced posted journal entry with the partner on the counter line', async () => {
    const partner = (await api.listPartners({ search: 'Говь' })).items[0];
    const draft = await api.createCashDocument({
      type: 'receipt',
      cashBankAccountId: cash.id,
      date: '2026-11-27',
      templateId: tpl('О03').id,
      counterAccountId: tpl('О03').counterAccountId,
      partnerId: partner.id,
      amount: '250000.00',
      description: 'Авлага төлсөн',
      personName: 'Б. Болд',
    });
    expect(draft.status).toBe('draft');
    expect(draft.number).toBeNull();

    const posted = await api.postCashDocument(draft.id);
    expect(posted.status).toBe('posted');
    // Seed-д нэг КО батлагдсан тул дараагийнх нь 2
    expect(posted.number).toBe('КО-2026-000002');
    expect(posted.journalEntryNumber).toMatch(/^ЖБ-2026-\d{6}$/);

    const entry = await api.getJournalEntry(posted.journalEntryId!);
    expect(entry.status).toBe('posted');
    expect(entry.source).toBe('treasury');
    expect(entry.reference).toBe(posted.number);
    const dt = entry.lines.find((l) => l.debit !== '0.00')!;
    const kt = entry.lines.find((l) => l.credit !== '0.00')!;
    expect(dt).toMatchObject({ accountId: cash.accountId, debit: '250000.00', partnerId: null });
    expect(kt).toMatchObject({ accountId: byCode('1201'), credit: '250000.00', partnerId: partner.id, partnerName: partner.name });

    // Банкны зарлага өөр цуваагаар дугаарлагдана
    const pay = await api.createCashDocument({
      type: 'payment',
      cashBankAccountId: bank.id,
      date: '2026-11-27',
      counterAccountId: byCode('7103'),
      amount: '100000.00',
      description: 'Түрээс',
    });
    expect((await api.postCashDocument(pay.id)).number).toBe('БЗ-2026-000002');

    // Журналаас шууд буцаах боломжгүй
    await expectApiError(api.reverseJournalEntry(entry.id, { date: '2026-11-28' }), 409);
    await expectApiError(api.deleteCashDocument(posted.id), 409);
  });

  it('rejects a cash payment that would make the cash balance negative', async () => {
    const book = await api.getCashBook(cash.id, { from: '2026-01-01', to: '2026-11-28' });
    expect(book.closingBalance).toBe('4865000.00');
    const tooMuch = await api.createCashDocument({
      type: 'payment',
      cashBankAccountId: cash.id,
      date: '2026-11-28',
      counterAccountId: byCode('7107'),
      amount: '4865000.01',
      description: 'Хэт их зарлага',
    });
    const err = await expectApiError(api.postCashDocument(tooMuch.id), 400);
    expect(err.message).toContain('үлдэгдэл хүрэлцэхгүй');
    expect((await api.getCashDocument(tooMuch.id)).status).toBe('draft');

    await api.updateCashDocument(tooMuch.id, {
      type: 'payment',
      cashBankAccountId: cash.id,
      date: '2026-11-28',
      counterAccountId: byCode('7107'),
      amount: '4865000.00',
      description: 'Бүх мөнгө',
    });
    expect((await api.postCashDocument(tooMuch.id)).status).toBe('posted');
  });

  it('checks template direction and requiresPartner', async () => {
    const base = {
      cashBankAccountId: cash.id,
      date: '2026-11-27',
      amount: '1000.00',
      description: 'Тест',
    };
    // Орлогын загварыг зарлагад
    await expectApiError(
      api.createCashDocument({ ...base, type: 'payment', templateId: tpl('О01').id, counterAccountId: tpl('О01').counterAccountId }),
      400,
    );
    // Харилцагч заавал
    await expectApiError(
      api.createCashDocument({ ...base, type: 'payment', templateId: tpl('З01').id, counterAccountId: tpl('З01').counterAccountId }),
      400,
    );
    // Касс өөрөө харьцсан данс байж болохгүй
    await expectApiError(api.createCashDocument({ ...base, type: 'receipt', counterAccountId: cash.accountId }), 400);
  });

  it('cancels a posted document with a reversal entry', async () => {
    const doc = await api.createCashDocument({
      type: 'receipt',
      cashBankAccountId: cash.id,
      date: '2026-11-27',
      counterAccountId: byCode('6201'),
      amount: '5000.00',
      description: 'Бусад орлого',
    });
    const posted = await api.postCashDocument(doc.id);
    await expectApiError(api.cancelCashDocument(doc.id, { date: '2026-11-26' }), 400);
    const cancelled = await api.cancelCashDocument(doc.id, { date: '2026-11-28', reason: 'Буруу бичсэн' });
    expect(cancelled.status).toBe('cancelled');
    const original = await api.getJournalEntry(posted.journalEntryId!);
    expect(original.status).toBe('reversed');
    const rev = await api.getJournalEntry(original.reversedById!);
    expect(rev.source).toBe('treasury');
    const gl = await api.getGeneralLedger({ accountId: byCode('6201'), from: '2026-11-01', to: '2026-11-30' });
    expect(gl.closingBalance).toBe(gl.openingBalance);
    // Кассын дэвтэрт хоёр мөр, хоёулаа баримттай холбоотой
    const book = await api.getCashBook(cash.id, { from: '2026-11-27', to: '2026-11-28' });
    expect(book.lines.map((l) => l.documentNumber)).toEqual([posted.number, posted.number]);
    await expectApiError(api.cancelCashDocument(doc.id, { date: '2026-11-28' }), 409);
  });

  it('computes the cash book running balance', async () => {
    const book = await api.getCashBook(cash.id, { from: '2026-11-01', to: '2026-11-30' });
    expect(book.openingBalance).toBe('3300000.00');
    expect(book.lines.map((l) => [l.receipt, l.payment, l.balance])).toEqual([
      ['1650000.00', '0.00', '4950000.00'],
      ['0.00', '85000.00', '4865000.00'],
    ]);
    expect(book.lines[0].documentNumber).toBe('КО-2026-000001');
    expect(book.totalReceipt).toBe('1650000.00');
    expect(book.totalPayment).toBe('85000.00');
    expect(book.closingBalance).toBe('4865000.00');
  });

  it('transfers between accounts and reverses a transfer once', async () => {
    const entry = await api.createTransfer({
      fromCashBankAccountId: cash.id,
      toCashBankAccountId: bank.id,
      date: '2026-11-27',
      amount: '1000000.00',
      description: 'Кассаас банкинд тушаасан',
    });
    expect(entry.status).toBe('posted');
    expect(entry.source).toBe('treasury');
    await expectApiError(
      api.createTransfer({ fromCashBankAccountId: cash.id, toCashBankAccountId: bank.id, date: '2026-11-27', amount: '9000000.00', description: 'Хэт их' }),
      400,
    );
    await expectApiError(api.reverseJournalEntry(entry.id, { date: '2026-11-28' }), 409);
    const rev = await api.reverseTransfer(entry.id, { date: '2026-11-28' });
    expect(rev.reversalOfId).toBe(entry.id);
    await expectApiError(api.reverseTransfer(entry.id, { date: '2026-11-28' }), 409);
    // Баримтын бичилтийг шилжүүлэг шиг буцаахгүй
    const docEntry = (await api.listCashDocuments({ status: 'posted' })).items[0].journalEntryId!;
    await expectApiError(api.reverseTransfer(docEntry, { date: '2026-11-28' }), 409);
  });

  it('rejects reversing a transfer when the receiving cash would go negative', async () => {
    const bankToCash = await api.createTransfer({
      fromCashBankAccountId: bank.id,
      toCashBankAccountId: cash.id,
      date: '2026-11-27',
      amount: '500000.00',
      description: 'Банкнаас касс руу',
    });
    // Кассаас бүх мөнгийг зарцуулна
    const pay = await api.createCashDocument({
      type: 'payment',
      cashBankAccountId: cash.id,
      date: '2026-11-27',
      counterAccountId: byCode('7107'),
      amount: '5365000.00',
      description: 'Их зарлага',
    });
    await api.postCashDocument(pay.id);
    await expectApiError(api.reverseTransfer(bankToCash.id, { date: '2026-11-28' }), 400);
  });

  it('aggregates partner balances by account and partner', async () => {
    const report = await api.getPartnerBalances({ from: '2026-11-01', to: '2026-11-30' });
    const nomin = report.rows.find((r) => r.partnerName === 'Номин Трейд ХХК' && r.accountCode === '3101')!;
    // 1-р сард 11,000,000 өглөг үүссэн (эхний үлдэгдэл), 11-р сард 3,000,000 төлсөн
    expect(nomin).toMatchObject({
      openingCredit: '11000000.00',
      periodDebit: '3000000.00',
      closingCredit: '8000000.00',
    });
    const gobi = report.rows.find((r) => r.partnerName === 'Говь Тэх ХХК' && r.accountCode === '1201')!;
    expect(gobi).toMatchObject({ periodDebit: '2200000.00', periodCredit: '2000000.00', closingDebit: '200000.00' });
    expect(report.rows.map((r) => r.accountCode)).toEqual([...report.rows.map((r) => r.accountCode)].sort());

    const onlyPartner = await api.getPartnerBalances({ from: '2026-01-01', to: '2026-12-31', partnerId: nomin.partnerId });
    expect(new Set(onlyPartner.rows.map((r) => r.partnerId))).toEqual(new Set([nomin.partnerId]));
  });

  it('manages partners: code series, duplicate regno, lookup', async () => {
    const p = await api.createPartner({
      type: 'organization',
      name: 'Цэцэг Хүнс ХХК',
      registrationNumber: '6011223',
      isVatPayer: true,
      isCustomer: true,
      isSupplier: false, bankAccounts: [],
    });
    expect(p.code).toBe('Х-00006');
    await expectApiError(
      api.createPartner({ type: 'organization', name: 'Давхар', registrationNumber: '6011223', isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] }),
      409,
    );
    await expectApiError(
      api.createPartner({ type: 'individual', name: 'Буруу регистр', registrationNumber: '1234567', isVatPayer: false, isCustomer: true, isSupplier: false, bankAccounts: [] }),
      400,
    );
    expect(await api.lookupRegistry('2765432')).toMatchObject({ found: true, name: 'Говь Тэх ХХК', isVatPayer: true });
    expect(await api.lookupRegistry('9999999')).toMatchObject({ found: false, name: null });
    expect((await api.listPartners({ role: 'supplier', isActive: 'true' })).items.every((x) => x.isSupplier && x.isActive)).toBe(true);
  });

  it('creates a fiscal year once', async () => {
    expect(await api.listPeriods(2027)).toHaveLength(0);
    const created = await api.createFiscalYear({ year: 2027 });
    expect(created).toHaveLength(12);
    expect(await api.listPeriods(2027)).toHaveLength(12);
    await expectApiError(api.createFiscalYear({ year: 2027 }), 409);
    await expectApiError(api.createFiscalYear({ year: 2026 }), 409);
  });
});
