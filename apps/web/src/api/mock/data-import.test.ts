import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import { importResultFromError } from '@/lib/data-import';
import type { ApiClient } from '../client';

describe('mock data import API', () => {
  let api: ApiClient;
  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    companyStore.set((await api.listCompanies()).find((c) => c.role === 'owner')!.id);
  });

  it('dry run validates without saving; real run is all-or-nothing with 400 + result body', async () => {
    const before = (await api.listPartners({})).total;
    const bad = { kind: 'partners' as const, rows: [{ name: 'Шинэ ХХК', registrationNumber: null }, { name: 'X' }] };
    const dry = await api.importData(bad.kind, { rows: bad.rows }, true);
    expect(dry).toMatchObject({ dryRun: true, total: 2, created: 0 });
    expect(dry.errors.some((e) => e.row === 2)).toBe(true);
    const err = await api.importData(bad.kind, { rows: bad.rows }, false).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect(importResultFromError(err)?.errors.length).toBeGreaterThan(0);
    expect((await api.listPartners({})).total).toBe(before);

    const ok = await api.importData('partners', { rows: [{ name: 'Шинэ ХХК' }, { name: 'Хоёр ХХК' }] }, false);
    expect(ok).toMatchObject({ created: 2, errors: [] });
    expect((await api.listPartners({})).total).toBe(before + 2);
  });

  it('opening balances require Dt = Kt and report totals', async () => {
    const rows = [
      { accountCode: '1101', debit: '100.00', credit: '0.00' },
      { accountCode: '3101', debit: '0.00', credit: '40.00' },
    ];
    const dry = await api.importData('opening_balances', { rows }, true);
    expect(dry.totals).toEqual({ debit: '100.00', credit: '40.00' });
    expect(dry.errors.some((e) => e.row === 0)).toBe(true);
  });
});
