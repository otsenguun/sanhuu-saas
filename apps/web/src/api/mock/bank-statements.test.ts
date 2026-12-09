import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from './mock-api';
import { suggestForLine, normalizeName, type SugContext } from './bank-statements-logic';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import type { ApiClient } from '../client';

describe('suggestForLine', () => {
  const ctx: SugContext = {
    partners: [
      { id: 'p1', name: 'Говь Тэх ХХК', registrationNumber: '2765432', bankAccounts: ['5012345678'] },
      { id: 'p2', name: 'Алтай «Трейд» ХХК', registrationNumber: null, bankAccounts: [] },
    ],
    accounts: [
      { id: 'a-ar', code: '1201', name: 'Авлага', partnerLedger: 'receivable' },
      { id: 'a-ap', code: '3101', name: 'Өглөг', partnerLedger: 'payable' },
      { id: 'a-rent', code: '7201', name: 'Түрээс', partnerLedger: null },
    ],
    templates: [],
    rules: [{ id: 'r1', keyword: 'түрээс', direction: 'out', templateId: null, counterAccountId: 'a-rent', partnerId: null, priority: 10, isActive: true }],
    openItems: [
      { lineId: 'l1', entryNumber: 'Ж-1', document: { number: 'НХ-1' }, date: '2026-01-05', remaining: '500000.00', status: 'open', partnerId: 'p1', side: 'receivable', direction: 'debit', accountId: 'a-ar' },
      { lineId: 'l2', entryNumber: 'Ж-2', document: null, date: '2026-02-05', remaining: '120000.00', status: 'open', partnerId: 'p1', side: 'receivable', direction: 'debit', accountId: 'a-ar' },
    ] as unknown as SugContext['openItems'],
  };

  it('matches partner by bank account and exact open item (high)', () => {
    const s = suggestForLine({ amount: '120000.00', description: 'төлбөр', counterpartyName: null, counterpartyAccount: '5012 345678' }, ctx);
    expect(s).toMatchObject({ confidence: 'high', partner: { id: 'p1', matchedBy: 'bank_account' }, openItem: { lineId: 'l2' }, counterAccount: { code: '1201' } });
  });
  it('falls back to the oldest open item (medium) and registration number', () => {
    const s = suggestForLine({ amount: '1000.00', description: 'РД 2765432 төлбөр', counterpartyName: null, counterpartyAccount: null }, ctx);
    expect(s).toMatchObject({ confidence: 'medium', partner: { matchedBy: 'registration_number' }, openItem: { lineId: 'l1' } });
  });
  it('matches by normalized name; partner without open items gets the settlement account (medium)', () => {
    expect(normalizeName('«Алтай Трейд» ХХК')).toBe('алтай трейд');
    const s = suggestForLine({ amount: '-5000.00', description: 'x', counterpartyName: 'Алтай Трейд', counterpartyAccount: null }, ctx);
    expect(s).toMatchObject({ confidence: 'medium', partner: { id: 'p2', matchedBy: 'name' }, counterAccount: { code: '3101' } });
  });
  it('applies rules by direction (high) and returns none otherwise', () => {
    expect(suggestForLine({ amount: '-9000.00', description: 'Оффисын ТҮРЭЭС', counterpartyName: null, counterpartyAccount: null }, ctx)).toMatchObject({
      confidence: 'high',
      ruleId: 'r1',
      counterAccount: { code: '7201' },
    });
    expect(suggestForLine({ amount: '9000.00', description: 'түрээс', counterpartyName: null, counterpartyAccount: null }, ctx).confidence).toBe('none');
  });
});

describe('mock bank statements API', () => {
  let api: ApiClient;
  let bankId: string;
  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
    bankId = (await api.listCashBankAccounts()).find((a) => a.kind === 'bank' && !a.currency)!.id;
  });

  it('imports with duplicate detection and posts a line as a cash document', async () => {
    const lines = [
      { date: '2026-11-20', amount: '1500000.00', description: 'Борлуулалт', reference: null, counterpartyName: 'Говь Тэх ХХК', counterpartyAccount: '5012345678' },
      { date: '2026-11-21', amount: '-20000.00', description: 'Шимтгэл', reference: null, counterpartyName: null, counterpartyAccount: null },
    ];
    const r1 = await api.importBankStatement({ cashBankAccountId: bankId, fileName: 'a.csv', lines });
    expect(r1).toMatchObject({ created: 2, duplicates: 0 });
    const r2 = await api.importBankStatement({ cashBankAccountId: bankId, fileName: 'a.csv', lines });
    expect(r2).toMatchObject({ created: 0, duplicates: 2 });

    const page = await api.listBankStatementLines({ cashBankAccountId: bankId, status: 'new' });
    const inc = page.items.find((l) => l.amount === '1500000.00')!;
    expect(inc.suggestion?.partner?.name).toBe('Говь Тэх ХХК');
    const accounts = await api.listAccounts();
    const posted = await api.postBankStatementLine(page.items.find((l) => l.amount === '-20000.00')!.id, {
      templateId: null,
      counterAccountId: accounts.find((a) => a.code === '1201')!.id,
      partnerId: null,
      description: 'Шимтгэл',
      settleLineId: null,
    });
    expect(posted.status).toBe('posted');
    expect(posted.cashDocument?.status).toBe('posted');
    await expect(api.postBankStatementLine(posted.id, { templateId: null, counterAccountId: accounts[0]!.id, partnerId: null, description: 'x', settleLineId: null })).rejects.toMatchObject({ status: 409 });
  });

  it('ignores/restores lines and manages rules', async () => {
    await api.importBankStatement({ cashBankAccountId: bankId, fileName: '', lines: [{ date: '2026-11-22', amount: '10.00', description: 'z', reference: null, counterpartyName: null, counterpartyAccount: null }] });
    const l = (await api.listBankStatementLines({ cashBankAccountId: bankId, status: 'new' })).items[0]!;
    expect((await api.ignoreBankStatementLine(l.id)).status).toBe('ignored');
    expect((await api.restoreBankStatementLine(l.id)).status).toBe('new');
    const acc = (await api.listAccounts()).find((a) => a.code === '1201')!;
    const rule = await api.createBankRule({ keyword: 'банк', direction: 'any', templateId: null, counterAccountId: acc.id, partnerId: null, priority: 5, isActive: true });
    expect((await api.listBankRules()).map((r) => r.id)).toContain(rule.id);
    await api.deleteBankRule(rule.id);
    expect(await api.listBankRules()).toHaveLength(0);
  });
});
