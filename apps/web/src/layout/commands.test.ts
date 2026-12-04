import { describe, expect, it } from 'vitest';
import { ALL_COMMANDS, CREATE_ACTIONS, pageCommands, searchCommands, visibleCommands } from './commands';
import { MODULE_GROUPS } from './modules';

const top = (q: string, role: Parameters<typeof visibleCommands>[0] = 'owner') =>
  searchCommands(q, visibleCommands(role)).map((c) => c.label);

describe('pageCommands', () => {
  it('includes every nav target exactly once', () => {
    const navTargets = new Set<string>();
    for (const g of MODULE_GROUPS)
      for (const m of g.modules) {
        if (m.to) navTargets.add(m.to);
        for (const t of m.tabs) {
          if (t.to) navTargets.add(t.to);
          for (const l of t.children ?? []) navTargets.add(l.to);
        }
      }
    const pages = pageCommands();
    expect(new Set(pages.map((p) => p.to))).toEqual(navTargets);
    expect(pages.length).toBe(navTargets.size);
  });
  it('has unique ids', () => {
    expect(new Set(ALL_COMMANDS.map((c) => c.id)).size).toBe(ALL_COMMANDS.length);
  });
});

describe('searchCommands', () => {
  it('finds actions by Cyrillic, transliteration and English', () => {
    expect(top('касс орлого')[0]).toBe('Орлогын мөнгөн баримт');
    expect(top('kass orlogo')[0]).toBe('Орлогын мөнгөн баримт');
    expect(top('tsalin')).toContain('Цалингийн тооцоо');
    expect(top('nehemjleh')).toEqual(expect.arrayContaining(['Борлуулалтын нэхэмжлэх', 'Худалдан авалтын нэхэмжлэх']));
    expect(top('uglug')).toContain('Жагсаалт');
    expect(top('guilgee balans')[0]).toBe('Гүйлгээ баланс');
    expect(top('trial balance')[0]).toBe('Гүйлгээ баланс');
    expect(top('invoice')).toContain('Борлуулалтын нэхэмжлэх');
    expect(top('hurungu')).toContain('Үндсэн хөрөнгө');
    expect(top('abcdefg')).toEqual([]);
  });
  it('"шинэ" / "new" lists create actions', () => {
    const labels = new Set(CREATE_ACTIONS.map((c) => c.label));
    expect(top('shine').filter((l) => labels.has(l)).length).toBe(CREATE_ACTIONS.length);
    expect(top('new').filter((l) => labels.has(l)).length).toBe(CREATE_ACTIONS.length);
  });
});

describe('role visibility', () => {
  const ids = (role: Parameters<typeof visibleCommands>[0]) => new Set(visibleCommands(role).map((c) => c.id));
  it('viewer sees pages but no create actions', () => {
    const v = ids('viewer');
    expect(CREATE_ACTIONS.some((c) => v.has(c.id))).toBe(false);
    expect(v.has('page:/reports/trial-balance')).toBe(true);
  });
  it('cashier can create cash documents but not invoices or journal entries', () => {
    const c = ids('cashier');
    expect(c.has('create:cash-receipt')).toBe(true);
    expect(c.has('create:cash-payment')).toBe(true);
    expect(c.has('create:sales-invoice')).toBe(false);
    expect(c.has('create:journal-entry')).toBe(false);
  });
  it('accountant creates everything; members/audit pages only for owner and chief accountant', () => {
    const a = ids('accountant');
    expect(CREATE_ACTIONS.every((c) => a.has(c.id))).toBe(true);
    expect(a.has('page:/settings/members')).toBe(false);
    expect(a.has('page:/audit-log')).toBe(false);
    expect(ids('owner').has('page:/settings/members')).toBe(true);
    expect(ids('chief_accountant').has('page:/audit-log')).toBe(true);
  });
  it('search respects role', () => {
    expect(top('kass orlogo', 'viewer')).not.toContain('Орлогын мөнгөн баримт');
    expect(top('gishuud', 'accountant')).toEqual([]);
    expect(top('gishuud', 'owner')).toEqual(['Гишүүд']);
  });
});
