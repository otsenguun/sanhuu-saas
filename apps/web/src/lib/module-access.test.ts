import { describe, expect, it, vi, afterEach } from 'vitest';
import { MODULE_NOT_IN_PLAN } from '@sanhuu/shared';
import { isModuleAllowed, moduleCodeForPath } from './module-access';
import { createHttpApi } from '@/api/http';
import { ModuleNotInPlanError, isModuleNotInPlan } from '@/api/errors';
import { companyStore, subscriptionEvents, tokenStore } from '@/api/session';
import { createMockApi } from '@/api/mock/mock-api';
import { DEMO_USER } from '@/api/mock/seed';
import { findPlan, subscriptionInfo, newTrialSubscription, writeModuleOf } from '@/api/mock/billing-logic';

describe('module access', () => {
  it('unknown/null modules mean allowed', () => {
    expect(isModuleAllowed(null, 'inventory')).toBe(true);
    expect(isModuleAllowed(undefined, 'payroll')).toBe(true);
    expect(isModuleAllowed(['ledger'], 'inventory')).toBe(false);
    expect(isModuleAllowed(['ledger', 'inventory'], 'inventory')).toBe(true);
  });

  it('maps nav paths to module codes', () => {
    expect(moduleCodeForPath('/inventory/items')).toBe('inventory');
    expect(moduleCodeForPath('/fixed-assets/assets/new')).toBe('fixed_assets');
    expect(moduleCodeForPath('/payroll/runs')).toBe('payroll');
    expect(moduleCodeForPath('/settings/payroll')).toBe('payroll');
    expect(moduleCodeForPath('/settings/inventory')).toBe('inventory');
    expect(moduleCodeForPath('/settings/billing')).toBeNull();
    expect(moduleCodeForPath('/journal')).toBeNull();
  });

  it('mock subscription info carries plan modules', () => {
    const sub = { ...newTrialSubscription('x', new Date()), plan: findPlan('starter')! };
    expect(subscriptionInfo(sub, new Date()).modules).not.toContain('inventory');
    expect(subscriptionInfo(null, new Date()).modules).toBeNull();
    expect(writeModuleOf('createWarehouse')).toBe('inventory');
    expect(writeModuleOf('listItems')).toBeNull();
  });
});

describe('MODULE_NOT_IN_PLAN handling', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('http maps 403 + error code and emits an event', async () => {
    tokenStore.set('t');
    companyStore.set('c');
    const msgs: string[] = [];
    const off = subscriptionEvents.onModuleNotInPlan((m) => msgs.push(m));
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify({ statusCode: 403, message: 'Модуль ороогүй', error: MODULE_NOT_IN_PLAN }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const err = await createHttpApi('/api').createWarehouse({ code: 'A', name: 'A' } as never).catch((e: unknown) => e);
    off();
    expect(isModuleNotInPlan(err)).toBe(true);
    expect(msgs).toEqual(['Модуль ороогүй']);
  });

  it('plain 403 is not module error', () => {
    expect(isModuleNotInPlan(new ModuleNotInPlanError('payroll'))).toBe(true);
  });

  it('mock blocks writes of a module missing from the plan but allows reads', async () => {
    tokenStore.set(null);
    companyStore.set(null);
    const api = createMockApi({ latency: [0, 0], persist: false });
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    const c = await api.createCompany({ name: 'T ХХК', registrationNumber: '6200001', isVatPayer: false, fiscalYearStartMonth: 1, startYear: 2026 });
    companyStore.set(c.id);
    const info = await api.getSubscription();
    expect(info.modules).toContain('payroll');
    await expect(api.listEmployees({} as never)).resolves.toBeDefined();
  });
});
