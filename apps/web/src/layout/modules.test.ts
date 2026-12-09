import { describe, expect, it } from 'vitest';
import { matchNav, moduleHref, visibleGroups, MODULE_GROUPS } from './modules';

const m = (p: string) => {
  const r = matchNav(p);
  return r ? [r.module.key, r.tab?.label, r.leaf?.label] : null;
};

describe('matchNav', () => {
  it('matches / only exactly', () => {
    expect(m('/')?.[0]).toBe('dashboard');
    expect(m('/unknown')).toBeNull();
    expect(m('/companies')).toBeNull();
  });
  it('matches detail/edit/new pages and query strings', () => {
    expect(m('/sales/invoices/123/edit')).toEqual(['settlements', 'Авлага', 'Борлуулалтын нэхэмжлэх']);
    expect(m('/inventory/documents/new?type=receipt')).toEqual(['inventory', 'Баримт', undefined]);
    expect(m('/inventory/opening-balances')).toEqual(['inventory', 'Эхний үлдэгдэл', undefined]);
    expect(m('/payroll/runs/5/payslips/9')?.[1]).toBe('Цалингийн тооцоо');
    expect(m('/partners?q=a#x')?.[0]).toBe('partners');
    expect(m('/journal/')?.[0]).toBe('journal');
  });
  it('uses segment boundaries and longest prefix', () => {
    expect(m('/reports/statement')?.[1]).toBe('Тооцоо нийлсэн акт');
    expect(m('/reports/statement-mapping')).toEqual(['reports', 'Тайлангийн мөр', undefined]);
    expect(m('/reports/receivables-aging')).toEqual(['settlements', 'Авлага', 'Насжилт']);
    expect(m('/reports/payables-aging')).toEqual(['settlements', 'Өглөг', 'Насжилт']);
    expect(m('/arap')).toEqual(['settlements', 'Нэгтгэл', undefined]);
    expect(m('/arap/receivables?partnerId=1')).toEqual(['settlements', 'Авлага', 'Жагсаалт']);
    expect(m('/arap/payables')).toEqual(['settlements', 'Өглөг', 'Жагсаалт']);
    expect(moduleHref(MODULE_GROUPS.flatMap((g) => g.modules).find((x) => x.key === 'settlements')!, undefined)).toBe('/arap');
    expect(m('/treasury/bank-statements')).toEqual(['treasury', 'Банкны хуулга', undefined]);
    expect(m('/treasury/bank-rules?x=1')).toEqual(['treasury', 'Банкны дүрэм', undefined]);
    expect(m('/settings/fixed-assets')?.[0]).toBe('settings');
    expect(m('/fixed-assets/assets/1')?.[0]).toBe('fixed-assets');
  });
});

describe('visibility', () => {
  const settings = MODULE_GROUPS.flatMap((g) => g.modules).find((x) => x.key === 'settings')!;
  it('module link goes to first visible tab', () => {
    expect(moduleHref(settings, undefined)).toBe('/settings/opening-balances');
    expect(visibleGroups(undefined).length).toBeGreaterThan(2);
  });
});
