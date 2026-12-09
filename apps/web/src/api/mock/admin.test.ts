import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from './mock-api';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';
import type { ApiClient } from '../client';

const T0 = new Date('2026-11-30T00:00:00.000Z');
const errorOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe('mock platform admin', () => {
  let api: ApiClient;
  beforeEach(async () => {
    tokenStore.set(null);
    companyStore.set(null);
    api = createMockApi({ latency: [0, 0], persist: false, now: () => T0 });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
  });

  it('demo user is a platform admin with 2FA', async () => {
    const me = await api.me();
    expect(me.isPlatformAdmin).toBe(true);
    expect(me.mfaEnabled).toBe(true);
  });

  it('non-admin gets 403', async () => {
    tokenStore.set(null);
    await api.register({ email: 'new@x.mn', password: 'Passw0rd!x', fullName: 'Шинэ Хэрэглэгч' });
    expect((await api.me()).isPlatformAdmin).toBe(false);
    const e = await errorOf(api.adminOverview());
    expect(e).toBeInstanceOf(ApiRequestError);
    expect((e as ApiRequestError).status).toBe(403);
  });

  it('overview and company list', async () => {
    const o = await api.adminOverview();
    expect(o.companies).toBeGreaterThanOrEqual(4);
    expect(o.trialsEndingSoon.length).toBeGreaterThan(0);
    expect(Number(o.mrr)).toBeGreaterThan(0);
    const list = await api.adminListCompanies({ search: 'алтан' });
    expect(list.items.map((c) => c.name)).toEqual(['Алтан Говь ХХК']);
  });

  it('extend, change plan and manual payment write admin actions; duplicate reference -> 409', async () => {
    const id = (await api.adminListCompanies({ search: 'Алтан' })).items[0]!.id;
    const before = await api.adminGetCompany(id);
    const ext = await api.adminExtend(id, { days: 10, reason: 'Урамшуулал' });
    expect(new Date(ext.endsAt!).getTime() - new Date(before.endsAt!).getTime()).toBe(10 * 86400000);
    expect((await api.adminChangePlan(id, { planCode: 'starter', reason: 'Хүсэлтээр' })).planCode).toBe('starter');
    const pay = await api.adminManualPayment(id, { planCode: 'business', period: 'monthly', amount: '90000.00', paidAt: '2026-11-29', reference: 'BANK-1', note: '' });
    expect(pay.status).toBe('active');
    expect(pay.invoices[0]).toMatchObject({ provider: 'manual', reference: 'BANK-1', status: 'paid' });
    expect(pay.adminActions.map((a) => a.action)).toEqual(['admin.manual_payment', 'admin.change_plan', 'admin.extend']);
    const dup = await errorOf(api.adminManualPayment(id, { planCode: 'business', period: 'monthly', amount: '90000.00', paidAt: '2026-11-29', reference: 'BANK-1', note: '' }));
    expect((dup as ApiRequestError).status).toBe(409);
  });

  it('user actions: cannot deactivate self; deactivate blocks login; reset 2FA', async () => {
    const users = await api.adminListUsers({});
    const self = users.items.find((u) => u.email === DEMO_USER.email)!;
    expect(self.isPlatformAdmin && self.mfaEnabled).toBe(true);
    expect(((await errorOf(api.adminDeactivateUser(self.id))) as ApiRequestError).status).toBe(400);
    const bold = users.items.find((u) => u.email === 'bold@altangobi.mn')!;
    expect((await api.adminDeactivateUser(bold.id)).isActive).toBe(false);
    expect((await api.adminActivateUser(bold.id)).isActive).toBe(true);
    expect((await api.adminResetMfa(self.id)).mfaEnabled).toBe(false);
    expect((await api.me()).mfaEnabled).toBe(false);
    expect(((await errorOf(api.adminOverview())) as ApiRequestError).status).toBe(403);
  });
});
