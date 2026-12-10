import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import type { ApiClient } from '../client';

describe('mock companies overview', () => {
  let api: ApiClient;

  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false, now: () => new Date('2026-06-15T09:00:00') });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
  });

  it('works without a selected company and returns a row per company', async () => {
    const companies = await api.listCompanies();
    const ov = await api.getCompaniesOverview('2026-06-15');
    expect(ov.date).toBe('2026-06-15');
    expect(ov.truncated).toBe(false);
    expect(ov.rows.map((r) => r.company.id).sort()).toEqual(companies.map((c) => c.id).sort());
    expect(ov.rows.every((r) => r.metrics && r.error === null)).toBe(true);
  });

  it('metrics match the per-company dashboard', async () => {
    const ov = await api.getCompaniesOverview('2026-06-15');
    for (const r of ov.rows) {
      companyStore.set(r.company.id);
      const d = await api.getDashboard('2026-06-15');
      expect(r.metrics).toMatchObject({
        cash: d.cash.total,
        receivable: d.receivable,
        payable: d.payable,
        monthProfit: d.pnl.month.profit,
        tasks: d.tasks,
      });
    }
  });

  it('requires authentication', async () => {
    tokenStore.set(null);
    await expect(api.getCompaniesOverview()).rejects.toMatchObject({ status: 401 });
  });
});
