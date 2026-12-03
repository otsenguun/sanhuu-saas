import { beforeEach, describe, expect, it } from 'vitest';
import type { Account } from '@sanhuu/shared';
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
  const companies = await api.listCompanies();
  const demo = companies.find((c) => c.role === 'owner')!;
  companyStore.set(demo.id);
  const accounts = await api.listAccounts();
  const byCode = (code: string) => accounts.find((a: Account) => a.code === code)!.id;
  return { api, byCode };
}

const expectApiError = async (p: Promise<unknown>, status: number) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiRequestError);
  expect((err as ApiRequestError).status).toBe(status);
};

describe('mock API', () => {
  let api: ApiClient;
  let byCode: (code: string) => string;

  beforeEach(async () => {
    ({ api, byCode } = await setup());
  });

  it('rejects requests without a session', async () => {
    tokenStore.set(null);
    await expectApiError(api.listAccounts(), 401);
  });

  it('seeds a balanced trial balance', async () => {
    const tb = await api.getTrialBalance({ from: '2026-01-01', to: '2026-12-31' });
    expect(tb.totals.periodDebit).toBe(tb.totals.periodCredit);
    expect(tb.totals.closingDebit).toBe(tb.totals.closingCredit);
    expect(tb.rows.length).toBeGreaterThan(30);
  });

  it('runs the draft -> post -> reverse lifecycle with numbering', async () => {
    const draft = await api.createJournalEntry({
      date: '2026-11-20',
      description: 'Тест',
      lines: [
        { accountId: byCode('7103'), debit: '500000.00', credit: '0.00' },
        { accountId: byCode('1102'), debit: '0.00', credit: '500000.00' },
      ],
    });
    expect(draft.status).toBe('draft');
    expect(draft.number).toBeNull();

    const posted = await api.postJournalEntry(draft.id);
    expect(posted.status).toBe('posted');
    expect(posted.number).toMatch(/^ЖБ-2026-\d{6}$/);
    await expectApiError(api.deleteJournalEntry(draft.id), 409);

    const rev = await api.reverseJournalEntry(draft.id, { date: '2026-11-21' });
    expect(rev.reversalOfId).toBe(draft.id);
    expect(rev.lines[0].credit).toBe('500000.00');
    const original = await api.getJournalEntry(draft.id);
    expect(original.status).toBe('reversed');
    expect(original.reversedById).toBe(rev.id);
    await expectApiError(api.reverseJournalEntry(draft.id, { date: '2026-11-22' }), 409);

    const gl = await api.getGeneralLedger({ accountId: byCode('7103'), from: '2026-11-01', to: '2026-11-30' });
    expect(gl.closingBalance).toBe(gl.openingBalance);
  });

  it('rejects unbalanced entries, group accounts and closed periods', async () => {
    await expectApiError(
      api.createJournalEntry({
        date: '2026-11-20',
        description: 'Тэнцээгүй',
        lines: [
          { accountId: byCode('1101'), debit: '10.00', credit: '0.00' },
          { accountId: byCode('6101'), debit: '0.00', credit: '9.00' },
        ],
      }),
      400,
    );
    await expectApiError(
      api.createJournalEntry({
        date: '2026-11-20',
        description: 'Бүлэг данс',
        lines: [
          { accountId: byCode('110'), debit: '10.00', credit: '0.00' },
          { accountId: byCode('6101'), debit: '0.00', credit: '10.00' },
        ],
      }),
      400,
    );
    // 1-р сар хаагдсан
    const draft = await api.createJournalEntry({
      date: '2026-01-20',
      description: 'Хаалттай үе',
      lines: [
        { accountId: byCode('1101'), debit: '10.00', credit: '0.00' },
        { accountId: byCode('6101'), debit: '0.00', credit: '10.00' },
      ],
    });
    await expectApiError(api.postJournalEntry(draft.id), 400);
  });

  it('closes and reopens periods', async () => {
    const periods = await api.listPeriods(2026);
    expect(periods).toHaveLength(12);
    const nov = periods.find((p) => p.month === 11)!;
    expect((await api.closePeriod(nov.id)).status).toBe('closed');
    await expectApiError(api.closePeriod(nov.id), 409);
    expect((await api.reopenPeriod(nov.id)).status).toBe('open');
  });

  it('validates new accounts against the parent group', async () => {
    await expectApiError(api.createAccount({ code: '1104', name: 'Буруу эцэг', type: 'asset', parentId: byCode('1101'), isGroup: false, partnerLedger: null }), 400);
    await expectApiError(api.createAccount({ code: '1104', name: 'Өөр төрөл', type: 'expense', parentId: byCode('110'), isGroup: false, partnerLedger: null }), 400);
    const created = await api.createAccount({ code: '1104', name: 'Харилцах данс — ХХБ', type: 'asset', parentId: byCode('110'), isGroup: false, partnerLedger: null });
    expect(created.normalBalance).toBe('debit');
    await expectApiError(api.createAccount({ code: '1104', name: 'Давхар', type: 'asset', parentId: byCode('110'), isGroup: false, partnerLedger: null }), 409);
  });
});
