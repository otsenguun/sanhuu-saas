import { beforeEach, describe, expect, it } from 'vitest';
import type { RecurringEntryInput } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

const expectApiError = async (p: Promise<unknown>, status: number) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiRequestError);
  expect((err as ApiRequestError).status).toBe(status);
};

describe('mock recurring entries API', () => {
  let api: ApiClient;
  let input: RecurringEntryInput;

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false, now: () => new Date('2026-06-15T09:00:00') });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
    const accounts = (await api.listAccounts()).filter((a) => !a.isGroup && a.isActive);
    const dr = accounts.find((a) => a.type === 'expense')!;
    const cr = accounts.find((a) => a.type === 'asset')!;
    input = {
      name: 'Түрээс',
      description: 'Түрээс {period} ({year}/{month})',
      reference: null,
      frequency: 'monthly',
      dayOfMonth: 31,
      startDate: '2026-01-15',
      endDate: null,
      autoPost: false,
      isActive: true,
      lines: [
        { accountId: dr.id, debit: '100000.00', credit: '0.00', description: null, partnerId: null },
        { accountId: cr.id, debit: '0.00', credit: '100000.00', description: null, partnerId: null },
      ],
    };
  });

  it('computes next date, due list with placeholders, and rejects unbalanced input', async () => {
    const r = await api.createRecurringEntry(input);
    expect(r.nextDate).toBe('2026-01-31');
    expect(r.amount).toBe('100000.00');
    const due = await api.listRecurringDue('2026-03-31');
    expect(due.map((d) => d.occurrenceDate)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    expect(due[1]!.description).toBe('Түрээс 2026-02 (2026/02)');
    await expectApiError(api.createRecurringEntry({ ...input, lines: [input.lines[0]!, { ...input.lines[1]!, credit: '5.00' }] }), 400);
    expect((await api.getDashboard('2026-03-31')).tasks.dueRecurringEntries).toBe(3);
  });

  it('generates idempotently, as drafts or posted, and blocks delete after generation', async () => {
    const draft = await api.createRecurringEntry(input);
    const posted = await api.createRecurringEntry({ ...input, name: 'Бусад', autoPost: true, startDate: '2026-11-01', dayOfMonth: 30 });
    const res = await api.generateRecurringEntries({ asOf: '2026-02-28', ids: [draft.id] });
    expect(res.errors).toEqual([]);
    expect(res.created.map((c) => [c.occurrenceDate, c.status, c.number])).toEqual([
      ['2026-01-31', 'draft', null],
      ['2026-02-28', 'draft', null],
    ]);
    const again = await api.generateRecurringEntries({ asOf: '2026-02-28', ids: [draft.id] });
    expect(again.created).toEqual([]);

    const all = await api.generateRecurringEntries({ asOf: '2026-11-30', ids: [posted.id] });
    expect(all.errors).toEqual([]);
    expect(all.created.filter((c) => c.recurringEntryId === posted.id)).toHaveLength(1);
    expect(all.created.find((c) => c.recurringEntryId === posted.id)).toMatchObject({ recurringEntryId: posted.id, status: 'posted' });
    expect(all.created.find((c) => c.recurringEntryId === posted.id)!.number).toBeTruthy();

    const detail = await api.getRecurringEntry(draft.id);
    expect(detail.generatedCount).toBe(2);
    expect(detail.lastGeneratedDate).toBe('2026-02-28');
    expect(detail.nextDate).toBe('2026-03-31');
    expect(detail.generated.map((g) => g.occurrenceDate)).toEqual(['2026-02-28', '2026-01-31']);
    const entry = await api.getJournalEntry(res.created[0]!.journalEntryId);
    expect(entry.description).toBe('Түрээс 2026-01 (2026/01)');
    expect(entry.status).toBe('draft');

    // Устгасан ноорог "үүссэн" хэвээр, дахин үүсэхгүй
    await api.deleteJournalEntry(res.created[0]!.journalEntryId);
    expect((await api.getRecurringEntry(draft.id)).generated.at(-1)!.journalEntryId).toBeNull();
    expect((await api.generateRecurringEntries({ asOf: '2026-02-28' })).created).toEqual([]);

    await expectApiError(api.deleteRecurringEntry(draft.id), 409);
    const fresh = await api.createRecurringEntry({ ...input, name: 'Шинэ' });
    await api.deleteRecurringEntry(fresh.id);
    await expectApiError(api.getRecurringEntry(fresh.id), 404);
  });

  it('skips remaining occurrences of a template on error (closed period), inactive ones are not due', async () => {
    const r = await api.createRecurringEntry({ ...input, autoPost: true, startDate: '2025-06-01', dayOfMonth: 10 });
    const res = await api.generateRecurringEntries({ asOf: '2026-02-10', ids: [r.id] });
    // 2025 оны үе нээгдээгүй -> эхний давталт алдаатай, бусад нь алгасагдана
    expect(res.created).toEqual([]);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]!.occurrenceDate).toBe('2025-06-10');
    await api.updateRecurringEntry(r.id, { ...input, isActive: false });
    expect(await api.listRecurringDue('2026-02-10')).toEqual([]);
    expect(await api.listRecurringEntries(false)).toEqual([]);
    expect(await api.listRecurringEntries(true)).toHaveLength(1);
  });
});
